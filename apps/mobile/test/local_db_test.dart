import 'dart:convert';

import 'package:drift/drift.dart' show OrderingTerm, Value;
import 'package:drift/native.dart';
import 'package:dukkan_mobile/data/local_db.dart';
import 'package:flutter_test/flutter_test.dart';

// These tests need the host's libsqlite3 (present on Linux/macOS dev machines and GitHub runners).
// If it cannot be loaded they report "skipped" instead of failing the build.
void main() {
  late DukkanDatabase db;
  var available = true;

  setUp(() async {
    try {
      db = DukkanDatabase(NativeDatabase.memory());
      await db.select(db.localProducts).get();
    } catch (_) {
      available = false;
    }
  });

  tearDown(() async {
    if (available) await db.close();
  });

  Future<void> seed({double stock = 10, bool initialized = true, String id = 'p1'}) {
    return db.into(db.localProducts).insert(LocalProductsCompanion.insert(
          id: id,
          sku: 'SKU-$id',
          name: 'شاي',
          price: const Value(10),
          cost: const Value(6),
          stock: Value(stock),
          stockInitialized: Value(initialized),
        ));
  }

  Future<void> sell(String id, double qty, {double paid = -1, String? customer, String method = 'cash'}) {
    final total = qty * 10;
    return db.recordOfflineSale(
      id: id,
      deviceId: 'device-1',
      actorGrant: 'grant',
      items: [
        {'productId': 'p1', 'quantity': qty, 'unitPrice': 10.0},
      ],
      total: total,
      paid: paid < 0 ? total : paid,
      discountAmount: 0,
      taxRate: 0,
      paymentMethod: method,
      customerId: customer,
    );
  }

  test('a sale lowers stock, stores its lines and queues numbered events', () async {
    if (!available) return markTestSkipped('libsqlite3 is not available');
    await seed();
    await sell('sale-1', 3);
    await sell('sale-2', 2);
    final product = await (db.select(db.localProducts)..where((t) => t.id.equals('p1'))).getSingle();
    expect(product.stock, 5);
    final events = await (db.select(db.outboxEvents)..orderBy([(t) => OrderingTerm.asc(t.sequence)])).get();
    expect(events.map((e) => e.sequence), [1, 2]);
    expect(events.first.eventType, 'sale.created');
    expect(events.first.state, 'pending');
    final payload = jsonDecode(events.first.payloadJson) as Map<String, dynamic>;
    expect(payload['total'], 30);
    expect((payload['items'] as List).single['quantity'], 3);
  });

  test('a rejected sale changes nothing (stock short, uninitialised, or credit without a customer)', () async {
    if (!available) return markTestSkipped('libsqlite3 is not available');
    await seed(stock: 2);
    await expectLater(sell('too-much', 5), throwsStateError);
    await expectLater(sell('credit', 1, paid: 0, method: 'credit'), throwsStateError);
    await seed(stock: 5, initialized: false, id: 'p2');
    await expectLater(
      db.recordOfflineSale(id: 'raw', deviceId: 'd', actorGrant: 'g', items: [
        {'productId': 'p2', 'quantity': 1.0, 'unitPrice': 10.0},
      ], total: 10, paid: 10, discountAmount: 0, taxRate: 0, paymentMethod: 'cash'),
      throwsStateError,
    );
    expect((await db.select(db.outboxEvents).get()), isEmpty);
    expect((await db.select(db.localSales).get()), isEmpty);
    expect((await (db.select(db.localProducts)..where((t) => t.id.equals('p1'))).getSingle()).stock, 2);
  });

  test('a failure on a later line rolls back the earlier lines of the same sale', () async {
    if (!available) return markTestSkipped('libsqlite3 is not available');
    await seed(stock: 10);
    await seed(stock: 0, id: 'p2');
    await expectLater(
      db.recordOfflineSale(id: 's', deviceId: 'd', actorGrant: 'g', items: [
        {'productId': 'p1', 'quantity': 4.0, 'unitPrice': 10.0},
        {'productId': 'p2', 'quantity': 1.0, 'unitPrice': 10.0},
      ], total: 50, paid: 50, discountAmount: 0, taxRate: 0, paymentMethod: 'cash'),
      throwsStateError,
    );
    expect((await (db.select(db.localProducts)..where((t) => t.id.equals('p1'))).getSingle()).stock, 10);
  });

  test('tax and discount in the total must match the shared calculation', () async {
    if (!available) return markTestSkipped('libsqlite3 is not available');
    await seed();
    await db.recordOfflineSale(id: 'vat', deviceId: 'd', actorGrant: 'g', items: [
      {'productId': 'p1', 'quantity': 10.0, 'unitPrice': 10.0},
    ], total: 102.6, paid: 102.6, discountAmount: 10, taxRate: 14, paymentMethod: 'card');
    final payload = jsonDecode((await db.select(db.outboxEvents).getSingle()).payloadJson) as Map<String, dynamic>;
    expect(payload['taxAmount'], 12.6);
    await seed(id: 'p3');
    await expectLater(
      db.recordOfflineSale(id: 'bad', deviceId: 'd', actorGrant: 'g', items: [
        {'productId': 'p3', 'quantity': 1.0, 'unitPrice': 10.0},
      ], total: 10, paid: 10, discountAmount: 0, taxRate: 14, paymentMethod: 'cash'),
      throwsStateError,
    );
  });

  test('a sale return puts stock back and tracks the returned quantity', () async {
    if (!available) return markTestSkipped('libsqlite3 is not available');
    await seed();
    await sell('sale-1', 4);
    await db.recordOfflineSaleReturn(id: 'ret-1', deviceId: 'device-1', actorGrant: 'g', saleId: 'sale-1', items: [
      {'productId': 'p1', 'quantity': 3.0},
    ], refundMethod: 'cash');
    expect((await (db.select(db.localProducts)..where((t) => t.id.equals('p1'))).getSingle()).stock, 9);
    expect((await db.select(db.localSaleItems).getSingle()).returnedQuantity, 3);
    await expectLater(
      db.recordOfflineSaleReturn(id: 'ret-2', deviceId: 'device-1', actorGrant: 'g', saleId: 'sale-1', items: [
        {'productId': 'p1', 'quantity': 2.0},
      ], refundMethod: 'cash'),
      throwsStateError,
    );
  });

  test('inventory adjustment cannot make stock negative; party payment validates input', () async {
    if (!available) return markTestSkipped('libsqlite3 is not available');
    await seed(stock: 3);
    await db.recordOfflineInventoryAdjustment(id: 'a1', deviceId: 'd', actorGrant: 'g', productId: 'p1', delta: -2);
    await expectLater(db.recordOfflineInventoryAdjustment(id: 'a2', deviceId: 'd', actorGrant: 'g', productId: 'p1', delta: -2), throwsStateError);
    await expectLater(db.recordOfflinePartyPayment(id: 'x', deviceId: 'd', actorGrant: 'g', partyType: 'customer', partyId: 'c', amount: 0, paymentMethod: 'cash'), throwsStateError);
    await expectLater(db.recordOfflinePartyPayment(id: 'x', deviceId: 'd', actorGrant: 'g', partyType: 'customer', partyId: 'c', amount: 5, paymentMethod: 'credit'), throwsStateError);
    await db.recordOfflinePartyPayment(id: 'pay', deviceId: 'd', actorGrant: 'g', partyType: 'supplier', partyId: 's1', amount: 50, paymentMethod: 'bank');
    final types = (await db.select(db.outboxEvents).get()).map((e) => e.eventType).toList();
    expect(types, ['inventory.adjustment', 'party.payment']);
  });

  test('a reviewed event goes back to pending with a fresh grant and keeps its sequence', () async {
    if (!available) return markTestSkipped('libsqlite3 is not available');
    await seed();
    await sell('sale-1', 1);
    final event = await db.select(db.outboxEvents).getSingle();
    await expectLater(db.requeueReviewedEvent(eventId: event.eventId, actorGrant: 'new'), throwsStateError); // not in review yet
    await (db.update(db.outboxEvents)..where((t) => t.eventId.equals(event.eventId))).write(const OutboxEventsCompanion(state: Value('review'), lastError: Value('رصيد غير كاف')));
    await (db.update(db.localSales)..where((t) => t.id.equals('sale-1'))).write(const LocalSalesCompanion(syncState: Value('review')));
    await db.requeueReviewedEvent(eventId: event.eventId, actorGrant: 'new');
    final again = await db.select(db.outboxEvents).getSingle();
    expect(again.state, 'pending');
    expect(again.lastError, isNull);
    expect(again.actorGrant, 'new');
    expect(again.sequence, event.sequence);
    expect((await db.select(db.localSales).getSingle()).syncState, 'pending');
  });
}

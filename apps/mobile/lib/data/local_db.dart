// Local (offline-first) database for the Dukkan mobile/desktop/web app.
//
// Every business operation is written in ONE local transaction that
//   1. validates the operation against the local state,
//   2. applies the optimistic effect (stock, returned quantities),
//   3. appends an event to the outbox with the next per-device sequence number.
// The sync service later pushes the outbox in sequence order. The event types and payload
// fields below mirror apps/api/src/sync/sync.service.ts; change both sides together.
import 'dart:convert';

import 'package:drift/drift.dart';
import 'package:drift_flutter/drift_flutter.dart';
import 'package:uuid/uuid.dart';

import '../domain/document_totals.dart';

part 'local_db.g.dart';

const _uuid = Uuid();

class LocalProducts extends Table {
  TextColumn get id => text()();
  TextColumn get sku => text()();
  TextColumn get barcode => text().nullable()();
  TextColumn get name => text()();
  TextColumn get unit => text().withDefault(const Constant('قطعة'))();
  RealColumn get cost => real().withDefault(const Constant(0))();
  RealColumn get price => real().withDefault(const Constant(0))();
  RealColumn get stock => real().withDefault(const Constant(0))();
  BoolColumn get stockInitialized => boolean().withDefault(const Constant(false))();
  IntColumn get serverVersion => integer().withDefault(const Constant(0))();

  @override
  Set<Column> get primaryKey => {id};
}

class LocalSales extends Table {
  TextColumn get id => text()();
  RealColumn get total => real()();
  RealColumn get paid => real()();
  TextColumn get paymentMethod => text()();
  DateTimeColumn get createdAt => dateTime()();
  RealColumn get discountAmount => real().withDefault(const Constant(0))();
  RealColumn get taxAmount => real().withDefault(const Constant(0))();
  TextColumn get customerId => text().nullable()();
  // pending -> synced | review (rejected by the server and waiting for a person)
  TextColumn get syncState => text().withDefault(const Constant('pending'))();

  @override
  Set<Column> get primaryKey => {id};
}

class LocalSaleItems extends Table {
  IntColumn get id => integer().autoIncrement()();
  TextColumn get saleId => text()();
  TextColumn get productId => text()();
  RealColumn get quantity => real()();
  RealColumn get unitPrice => real()();
  RealColumn get returnedQuantity => real().withDefault(const Constant(0))();

}

class LocalPurchases extends Table {
  TextColumn get id => text()();
  RealColumn get total => real()();
  RealColumn get paid => real()();
  TextColumn get paymentMethod => text()();
  DateTimeColumn get createdAt => dateTime()();
  TextColumn get supplierId => text().nullable()();
  TextColumn get syncState => text().withDefault(const Constant('pending'))();

  @override
  Set<Column> get primaryKey => {id};
}

class LocalPurchaseItems extends Table {
  IntColumn get id => integer().autoIncrement()();
  TextColumn get purchaseId => text()();
  TextColumn get productId => text()();
  RealColumn get quantity => real()();
  RealColumn get unitCost => real()();
  RealColumn get returnedQuantity => real().withDefault(const Constant(0))();
}

class OutboxEvents extends Table {
  TextColumn get eventId => text()();
  TextColumn get deviceId => text()();
  IntColumn get sequence => integer()();
  TextColumn get actorGrant => text()();
  TextColumn get eventType => text()();
  TextColumn get entityId => text()();
  TextColumn get payloadJson => text()();
  DateTimeColumn get occurredAt => dateTime()();
  // pending -> synced | review
  TextColumn get state => text().withDefault(const Constant('pending'))();
  TextColumn get lastError => text().nullable()();

  @override
  Set<Column> get primaryKey => {eventId};

  @override
  List<Set<Column>> get uniqueKeys => [
        {deviceId, sequence},
      ];
}

class InboxEvents extends Table {
  IntColumn get cursor => integer()();
  TextColumn get eventId => text()();
  TextColumn get eventType => text()();
  TextColumn get entityId => text()();
  TextColumn get payloadJson => text()();
  DateTimeColumn get occurredAt => dateTime()();

  @override
  Set<Column> get primaryKey => {cursor};
}

class SyncMetadata extends Table {
  TextColumn get key => text()();
  TextColumn get value => text()();

  @override
  Set<Column> get primaryKey => {key};
}

double _round2(double v) => double.parse(v.toStringAsFixed(2));
double _round3(double v) => double.parse(v.toStringAsFixed(3));

double _quantity(Object? raw) {
  final q = (raw as num?)?.toDouble();
  if (q == null || !q.isFinite || q <= 0 || q > 1e9) {
    throw StateError('الكمية يجب أن تكون رقمًا أكبر من صفر.');
  }
  return _round3(q);
}

double _money(Object? raw, String label) {
  final v = (raw as num?)?.toDouble();
  if (v == null || !v.isFinite || v < 0) throw StateError('$label غير صحيح.');
  return _round2(v);
}

@DriftDatabase(
  tables: [
    LocalProducts,
    LocalSales,
    LocalSaleItems,
    LocalPurchases,
    LocalPurchaseItems,
    OutboxEvents,
    InboxEvents,
    SyncMetadata,
  ],
)
class DukkanDatabase extends _$DukkanDatabase {
  DukkanDatabase([QueryExecutor? executor])
      : super(executor ??
            driftDatabase(
              name: 'dukkan',
              web: DriftWebOptions(
                sqlite3Wasm: Uri.parse('sqlite3.wasm'),
                driftWorker: Uri.parse('drift_worker.js'),
              ),
            ));

  @override
  int get schemaVersion => 1;

  @override
  MigrationStrategy get migration => MigrationStrategy(
        onCreate: (m) async {
          await m.createAll();
          await customStatement('CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON local_sale_items (sale_id, product_id)');
          await customStatement('CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase ON local_purchase_items (purchase_id, product_id)');
          await customStatement('CREATE INDEX IF NOT EXISTS idx_outbox_state ON outbox_events (state, sequence)');
        },
        beforeOpen: (details) async {
          await customStatement('PRAGMA foreign_keys = ON');
        },
      );

  // ----------------------------------------------------------------------------------------- outbox
  Future<int> _nextSequence() async {
    final highest = outboxEvents.sequence.max();
    final row = await (selectOnly(outboxEvents)..addColumns([highest])).getSingle();
    return (row.read(highest) ?? 0) + 1;
  }

  Future<void> _enqueue({
    required String deviceId,
    required String actorGrant,
    required String type,
    required String entityId,
    required Map<String, dynamic> payload,
  }) async {
    if (actorGrant.isEmpty) {
      throw StateError('لا توجد صلاحية دون إنترنت على هذا الجهاز. سجّل الدخول مرة أخرى مع الاتصال بالخادم.');
    }
    await into(outboxEvents).insert(OutboxEventsCompanion.insert(
      eventId: _uuid.v4(),
      deviceId: deviceId,
      sequence: await _nextSequence(),
      actorGrant: actorGrant,
      eventType: type,
      entityId: entityId,
      payloadJson: jsonEncode(payload),
      occurredAt: DateTime.now().toUtc(),
    ));
  }

  Future<LocalProduct> _product(String productId) async {
    final product = await (select(localProducts)..where((t) => t.id.equals(productId))).getSingleOrNull();
    if (product == null) throw StateError('الصنف غير موجود على هذا الجهاز. اضغط مزامنة أولًا.');
    return product;
  }

  Future<void> _addStock(String productId, double delta) async {
    final product = await _product(productId);
    await (update(localProducts)..where((t) => t.id.equals(productId))).write(
      LocalProductsCompanion(stock: Value(_round3(product.stock + delta))),
    );
  }

  // ------------------------------------------------------------------------------------------ sales
  Future<void> recordOfflineSale({
    required String id,
    required String deviceId,
    required String actorGrant,
    required List<Map<String, dynamic>> items,
    required double total,
    required double paid,
    required double discountAmount,
    required double taxRate,
    required String paymentMethod,
    String? customerId,
  }) async {
    if (items.isEmpty) throw StateError('أضف صنفًا واحدًا على الأقل.');
    if (!const ['cash', 'card', 'bank', 'credit'].contains(paymentMethod)) throw StateError('طريقة الدفع غير مدعومة.');
    await transaction(() async {
      final lines = <Map<String, dynamic>>[];
      var subtotal = 0.0;
      for (final item in items) {
        final productId = item['productId'] as String;
        final quantity = _quantity(item['quantity']);
        final unitPrice = _money(item['unitPrice'], 'سعر البيع');
        final product = await _product(productId);
        if (!product.stockInitialized) {
          throw StateError('رصيد «${product.name}» غير مهيأ. اضبط رصيد أول المدة قبل البيع.');
        }
        if (product.stock + 1e-9 < quantity) {
          throw StateError('الرصيد غير كافٍ للصنف «${product.name}» (المتاح ${product.stock}).');
        }
        await _addStock(productId, -quantity);
        subtotal += quantity * unitPrice;
        lines.add({'productId': productId, 'quantity': quantity, 'unitPrice': unitPrice});
      }
      final totals = DocumentTotals.calculate(subtotal: _round2(subtotal), discount: discountAmount, taxRate: taxRate);
      if ((totals.total - total).abs() > 0.03) throw StateError('إجمالي الفاتورة لا يطابق الأصناف والخصم والضريبة.');
      final settled = _money(paid, 'المبلغ المدفوع');
      if (settled > totals.total + 0.005) throw StateError('المدفوع أكبر من إجمالي الفاتورة.');
      if (totals.total - settled > 0.005 && (customerId == null || customerId.isEmpty)) {
        throw StateError('البيع الآجل أو بدفعة جزئية يحتاج معرّف العميل.');
      }
      await into(localSales).insert(LocalSalesCompanion.insert(
        id: id,
        total: totals.total,
        paid: settled,
        paymentMethod: paymentMethod,
        createdAt: DateTime.now(),
        discountAmount: Value(totals.discount),
        taxAmount: Value(totals.tax),
        customerId: Value(customerId),
      ));
      for (final line in lines) {
        await into(localSaleItems).insert(LocalSaleItemsCompanion.insert(
          saleId: id,
          productId: line['productId'] as String,
          quantity: line['quantity'] as double,
          unitPrice: line['unitPrice'] as double,
        ));
      }
      await _enqueue(deviceId: deviceId, actorGrant: actorGrant, type: 'sale.created', entityId: id, payload: {
        if (customerId != null && customerId.isNotEmpty) 'customerId': customerId,
        'discountAmount': totals.discount,
        'items': lines,
        'paid': settled,
        'paymentMethod': paymentMethod,
        'taxAmount': totals.tax,
        'taxRate': taxRate,
        'total': totals.total,
      });
    });
  }

  Future<void> recordOfflineSaleReturn({
    required String id,
    required String deviceId,
    required String actorGrant,
    required String saleId,
    required List<Map<String, dynamic>> items,
    required String refundMethod,
  }) async {
    if (items.isEmpty) throw StateError('اختر صنفًا واحدًا على الأقل للمرتجع.');
    await transaction(() async {
      final lines = <Map<String, dynamic>>[];
      for (final item in items) {
        final productId = item['productId'] as String;
        final quantity = _quantity(item['quantity']);
        final soldLines = await (select(localSaleItems)
              ..where((t) => t.saleId.equals(saleId) & t.productId.equals(productId))
              ..orderBy([(t) => OrderingTerm.asc(t.id)]))
            .get();
        // The sale may come from another device and not be on this one yet; then the server is the judge.
        if (soldLines.isNotEmpty) {
          final available = soldLines.fold<double>(0, (sum, l) => sum + l.quantity - l.returnedQuantity);
          if (quantity > available + 1e-9) throw StateError('الكمية المرتجعة أكبر من المتاح للإرجاع ($available).');
          var remaining = quantity;
          for (final line in soldLines) {
            if (remaining <= 0) break;
            final room = line.quantity - line.returnedQuantity;
            if (room <= 0) continue;
            final take = remaining < room ? remaining : room;
            await (update(localSaleItems)..where((t) => t.id.equals(line.id))).write(
              LocalSaleItemsCompanion(returnedQuantity: Value(_round3(line.returnedQuantity + take))),
            );
            remaining = _round3(remaining - take);
          }
        }
        final product = await (select(localProducts)..where((t) => t.id.equals(productId))).getSingleOrNull();
        if (product != null && product.stockInitialized) await _addStock(productId, quantity);
        lines.add({'productId': productId, 'quantity': quantity});
      }
      await _enqueue(deviceId: deviceId, actorGrant: actorGrant, type: 'sale.returned', entityId: id, payload: {
        'saleId': saleId,
        'items': lines,
        'refundMethod': refundMethod,
      });
    });
  }

  // -------------------------------------------------------------------------------------- purchases
  Future<void> recordOfflinePurchase({
    required String id,
    required String deviceId,
    required String actorGrant,
    required List<Map<String, dynamic>> items,
    required double total,
    required double paid,
    required double discountAmount,
    required double taxRate,
    required String paymentMethod,
    String? supplierId,
  }) async {
    if (items.isEmpty) throw StateError('أضف صنفًا واحدًا على الأقل.');
    if (!const ['cash', 'card', 'bank', 'credit'].contains(paymentMethod)) throw StateError('طريقة الدفع غير مدعومة.');
    await transaction(() async {
      final lines = <Map<String, dynamic>>[];
      var subtotal = 0.0;
      for (final item in items) {
        final productId = item['productId'] as String;
        final quantity = _quantity(item['quantity']);
        final unitCost = _money(item['unitCost'], 'تكلفة الوحدة');
        final product = await _product(productId);
        if (product.stockInitialized) await _addStock(productId, quantity);
        subtotal += quantity * unitCost;
        lines.add({'productId': productId, 'quantity': quantity, 'unitCost': unitCost});
      }
      final totals = DocumentTotals.calculate(subtotal: _round2(subtotal), discount: discountAmount, taxRate: taxRate);
      if ((totals.total - total).abs() > 0.03) throw StateError('إجمالي المشتريات لا يطابق الأصناف والخصم والضريبة.');
      final settled = paymentMethod == 'credit' ? 0.0 : _money(paid, 'المبلغ المدفوع');
      if (settled > totals.total + 0.005) throw StateError('المدفوع أكبر من إجمالي الفاتورة.');
      if (totals.total - settled > 0.005 && (supplierId == null || supplierId.isEmpty)) {
        throw StateError('الشراء الآجل أو بدفعة جزئية يحتاج معرّف المورد.');
      }
      await into(localPurchases).insert(LocalPurchasesCompanion.insert(
        id: id,
        total: totals.total,
        paid: settled,
        paymentMethod: paymentMethod,
        createdAt: DateTime.now(),
        supplierId: Value(supplierId),
      ));
      for (final line in lines) {
        await into(localPurchaseItems).insert(LocalPurchaseItemsCompanion.insert(
          purchaseId: id,
          productId: line['productId'] as String,
          quantity: line['quantity'] as double,
          unitCost: line['unitCost'] as double,
        ));
      }
      await _enqueue(deviceId: deviceId, actorGrant: actorGrant, type: 'purchase.created', entityId: id, payload: {
        'discountAmount': totals.discount,
        'items': lines,
        'paid': settled,
        'paymentMethod': paymentMethod,
        if (supplierId != null && supplierId.isNotEmpty) 'supplierId': supplierId,
        'taxAmount': totals.tax,
        'taxRate': taxRate,
        'total': totals.total,
      });
    });
  }

  Future<void> recordOfflinePurchaseReturn({
    required String id,
    required String deviceId,
    required String actorGrant,
    required String purchaseId,
    required List<Map<String, dynamic>> items,
    required String refundMethod,
  }) async {
    if (items.isEmpty) throw StateError('اختر صنفًا واحدًا على الأقل للمرتجع.');
    await transaction(() async {
      final lines = <Map<String, dynamic>>[];
      for (final item in items) {
        final productId = item['productId'] as String;
        final quantity = _quantity(item['quantity']);
        final boughtLines = await (select(localPurchaseItems)
              ..where((t) => t.purchaseId.equals(purchaseId) & t.productId.equals(productId))
              ..orderBy([(t) => OrderingTerm.asc(t.id)]))
            .get();
        if (boughtLines.isNotEmpty) {
          final available = boughtLines.fold<double>(0, (sum, l) => sum + l.quantity - l.returnedQuantity);
          if (quantity > available + 1e-9) throw StateError('الكمية المرتجعة أكبر من المتاح للإرجاع ($available).');
          var remaining = quantity;
          for (final line in boughtLines) {
            if (remaining <= 0) break;
            final room = line.quantity - line.returnedQuantity;
            if (room <= 0) continue;
            final take = remaining < room ? remaining : room;
            await (update(localPurchaseItems)..where((t) => t.id.equals(line.id))).write(
              LocalPurchaseItemsCompanion(returnedQuantity: Value(_round3(line.returnedQuantity + take))),
            );
            remaining = _round3(remaining - take);
          }
        }
        final product = await _product(productId);
        if (product.stockInitialized) {
          if (product.stock + 1e-9 < quantity) {
            throw StateError('لا يمكن إرجاع $quantity من «${product.name}»؛ الرصيد الحالي ${product.stock}.');
          }
          await _addStock(productId, -quantity);
        }
        lines.add({'productId': productId, 'quantity': quantity});
      }
      await _enqueue(deviceId: deviceId, actorGrant: actorGrant, type: 'purchase.returned', entityId: id, payload: {
        'purchaseId': purchaseId,
        'items': lines,
        'refundMethod': refundMethod,
      });
    });
  }

  // ---------------------------------------------------------------------------------- stock / money
  Future<void> recordOfflineInventoryAdjustment({
    required String id,
    required String deviceId,
    required String actorGrant,
    required String productId,
    required double delta,
  }) async {
    if (!delta.isFinite || delta == 0 || delta.abs() > 1e9) throw StateError('أدخل زيادة أو نقصًا صحيحًا (لا يساوي صفرًا).');
    final amount = _round3(delta);
    await transaction(() async {
      final product = await _product(productId);
      if (!product.stockInitialized) throw StateError('رصيد «${product.name}» غير مهيأ. استخدم رصيد أول المدة أولًا.');
      if (product.stock + amount < -1e-9) throw StateError('التسوية تجعل رصيد «${product.name}» سالبًا.');
      await _addStock(productId, amount);
      await _enqueue(
        deviceId: deviceId,
        actorGrant: actorGrant,
        type: 'inventory.adjustment',
        entityId: id,
        payload: {'productId': productId, 'delta': amount},
      );
    });
  }

  Future<void> recordOfflinePartyPayment({
    required String id,
    required String deviceId,
    required String actorGrant,
    required String partyType,
    required String partyId,
    required double amount,
    required String paymentMethod,
  }) async {
    if (!const ['customer', 'supplier'].contains(partyType)) throw StateError('اختر عميلًا أو موردًا.');
    if (partyId.trim().isEmpty) throw StateError('أدخل معرّف العميل أو المورد.');
    if (!amount.isFinite || amount <= 0) throw StateError('أدخل مبلغًا أكبر من صفر.');
    if (!const ['cash', 'card', 'bank'].contains(paymentMethod)) throw StateError('طريقة الدفع يجب أن تكون نقدي أو بنك أو بطاقة.');
    await transaction(() => _enqueue(
          deviceId: deviceId,
          actorGrant: actorGrant,
          type: 'party.payment',
          entityId: id,
          payload: {
            'partyType': partyType,
            'partyId': partyId.trim(),
            'amount': _round2(amount),
            'paymentMethod': paymentMethod,
          },
        ));
  }

  // --------------------------------------------------------------------------------------- review
  /// Put a server-rejected event back in the queue (same sequence) after the cause was fixed.
  /// A fresh grant replaces the stored one because the original may have expired.
  Future<void> requeueReviewedEvent({required String eventId, required String actorGrant}) async {
    if (actorGrant.isEmpty) throw StateError('لا توجد صلاحية دون إنترنت على هذا الجهاز. سجّل الدخول مرة أخرى.');
    await transaction(() async {
      final event = await (select(outboxEvents)..where((t) => t.eventId.equals(eventId))).getSingleOrNull();
      if (event == null || event.state != 'review') throw StateError('هذه العملية ليست في قائمة المراجعة.');
      await (update(outboxEvents)..where((t) => t.eventId.equals(eventId))).write(
        OutboxEventsCompanion(actorGrant: Value(actorGrant), state: const Value('pending'), lastError: const Value(null)),
      );
      await (update(localSales)..where((t) => t.id.equals(event.entityId))).write(const LocalSalesCompanion(syncState: Value('pending')));
      await (update(localPurchases)..where((t) => t.id.equals(event.entityId))).write(const LocalPurchasesCompanion(syncState: Value('pending')));
    });
  }
}

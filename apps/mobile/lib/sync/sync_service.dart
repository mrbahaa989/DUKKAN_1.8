import 'dart:convert';
import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:drift/drift.dart';
import 'package:dio/dio.dart';
import 'package:dukkan_mobile/data/local_db.dart';

class SyncService {
  SyncService(this.db, this.dio, {required this.baseUrl, required this.deviceId, required this.deviceToken});
  final DukkanDatabase db;
  final Dio dio;
  final String baseUrl, deviceId, deviceToken;

  Options get _options => Options(headers: {'Authorization': 'Bearer $deviceToken'});

  Future<T> _retry<T>(Future<T> Function() operation, {int attempts=4}) async {
    DioException? lastError;
    for (var attempt=0; attempt<attempts; attempt++) {
      try { return await operation(); }
      on DioException catch (error) {
        lastError=error;
        final status=error.response?.statusCode ?? 0;
        final transient=status==408 || status==429 || status>=500 || error.type==DioExceptionType.connectionTimeout || error.type==DioExceptionType.receiveTimeout || error.type==DioExceptionType.sendTimeout || error.type==DioExceptionType.connectionError;
        if (!transient || attempt==attempts-1) rethrow;
        await Future<void>.delayed(Duration(milliseconds: 400 * (1 << attempt)));
      }
    }
    throw lastError ?? StateError('مزامنة الشبكة فشلت دون خطأ محدد.');
  }

  Future<Map<String, dynamic>> synchronize() async {
    final connectivity = await Connectivity().checkConnectivity();
    if (connectivity.contains(ConnectivityResult.none)) return {'online': false, 'sent': 0, 'message': 'سيتم الاحتفاظ بالعمليات على الجهاز حتى عودة الإنترنت'};
    final needsReview = await (db.select(db.outboxEvents)..where((t) => t.state.equals('review'))..limit(1)).get();
    if (needsReview.isNotEmpty) {
      return {'online': true, 'sent': 0, 'reviewRequired': true, 'message': 'توجد عملية سابقة تحتاج مراجعة. أوقفنا إرسال العمليات التالية للحفاظ على ترتيب الحسابات والمخزون.'};
    }
    final pending = await (db.select(db.outboxEvents)..where((t) => t.state.equals('pending'))..orderBy([(t) => OrderingTerm.asc(t.sequence)])..limit(100)).get();
    // Never overwrite optimistic local stock with the server snapshot before queued offline sales are pushed.
    if (pending.isEmpty) await _pullCatalog();
    var sent = 0;
    var hadRejected = false;
    for (var i = 0; i < pending.length; i += 100) {
      final batch = pending.skip(i).take(100).toList();
      try {
        final response = await _retry(() => dio.post('$baseUrl/api/v1/sync/push', options: _options, data: {'deviceId': deviceId, 'events': batch.map((e) => {'eventId': e.eventId, 'deviceId': e.deviceId, 'sequence': e.sequence, 'actorGrant': e.actorGrant, 'type': e.eventType, 'entityId': e.entityId, 'payload': jsonDecode(e.payloadJson), 'occurredAt': e.occurredAt.toUtc().toIso8601String()}).toList()}));
        final data = response.data as Map<String, dynamic>;
        final accepted = (data['accepted'] as List).cast<String>().toSet();
        final duplicates = (data['duplicates'] as List).cast<String>().toSet();
        final rejected = (data['rejected'] as List).cast<Map>();
        for (final e in batch) {
          if (accepted.contains(e.eventId) || duplicates.contains(e.eventId)) {
            await (db.update(db.outboxEvents)..where((t) => t.eventId.equals(e.eventId))).write(const OutboxEventsCompanion(state: Value('synced'), lastError: Value(null)));
            await (db.update(db.localSales)..where((t) => t.id.equals(e.entityId))).write(const LocalSalesCompanion(syncState: Value('synced')));
            sent++;
          } else {
            final matches = rejected.where((r) => r['eventId'] == e.eventId);
            final failure = matches.isEmpty ? null : matches.first;
            if (failure != null) {
              hadRejected = true;
              await (db.update(db.outboxEvents)..where((t) => t.eventId.equals(e.eventId))).write(OutboxEventsCompanion(state: const Value('review'), lastError: Value(failure['reason'].toString())));
              await (db.update(db.localSales)..where((t) => t.id.equals(e.entityId))).write(const LocalSalesCompanion(syncState: Value('review')));
            }
          }
        }
      } on DioException catch (error) {
        for (final e in batch) { await (db.update(db.outboxEvents)..where((t) => t.eventId.equals(e.eventId))).write(OutboxEventsCompanion(lastError: Value(error.message ?? 'Network error'))); }
        return {'online': true, 'sent': sent, 'error': true, 'message': 'تعذر إكمال المزامنة؛ لم تُحذف العمليات المحلية'};
      }
      if (hadRejected) break; // Never send a later page after an earlier sequence was rejected.
    }
    if (hadRejected) {
      await (db.delete(db.syncMetadata)..where((t) => t.key.equals('catalog_updated_at'))).go();
    }
    final pulled = await _pullRemoteEvents();
    await _pullCatalog(); // Reconcile stock from the authoritative branch snapshot; never replay old stock deltas over a fresh snapshot.
    return {'online': true, 'sent': sent, 'received': pulled, 'reviewRequired': hadRejected, 'message': hadRejected ? 'اكتملت المزامنة مع عمليات تحتاج مراجعة. تمت مطابقة أرصدة الأصناف مع الخادم.' : 'اكتملت محاولة المزامنة'};
  }

  Future<void> _pullCatalog() async {
    final meta = await (db.select(db.syncMetadata)..where((t) => t.key.equals('catalog_updated_at'))).getSingleOrNull();
    var after = meta?.value ?? '';
    for (var page = 0; page < 10; page++) {
      final response = await _retry(() => dio.get('$baseUrl/api/v1/sync/catalog', queryParameters: {'deviceId': deviceId, if (after.isNotEmpty) 'after': after}, options: _options));
      final data = response.data as Map<String, dynamic>;
      final products = (data['products'] as List).cast<Map<String, dynamic>>();
      await db.transaction(() async {
        for (final p in products) {
          await db.into(db.localProducts).insertOnConflictUpdate(LocalProductsCompanion.insert(
            id: p['id'] as String, sku: p['sku'] as String, barcode: Value(p['barcode'] as String?),
            name: p['name'] as String, unit: Value(p['unit'] as String? ?? 'قطعة'),
            cost: Value((p['cost'] as num? ?? 0).toDouble()), price: Value((p['price'] as num).toDouble()),
            stock: Value((p['stock'] as num).toDouble()), stockInitialized: Value(p['stock_initialized'] == true), serverVersion: const Value(0)));
        }
        if (products.isNotEmpty) after = data['nextUpdatedAt'] as String? ?? (products.last['updated_at'] as String);
        await db.into(db.syncMetadata).insertOnConflictUpdate(SyncMetadataCompanion.insert(key: 'catalog_updated_at', value: after));
      });
      if (data['hasMore'] != true || products.isEmpty) break;
    }
  }

  Future<int> _pullRemoteEvents() async {
    final meta = await (db.select(db.syncMetadata)..where((t) => t.key.equals('server_cursor'))).getSingleOrNull();
    var cursor = int.tryParse(meta?.value ?? '0') ?? 0;
    var received = 0;
    for (var page = 0; page < 10; page++) {
      final response = await _retry(() => dio.get('$baseUrl/api/v1/sync/pull', queryParameters: {'deviceId': deviceId, 'after': cursor}, options: _options));
      final data = response.data as Map<String, dynamic>;
      final events = (data['events'] as List).cast<Map<String, dynamic>>();
      if (events.isEmpty) break;
      await db.transaction(() async {
        for (final event in events) {
          final eventCursor = (event['cursor'] as num).toInt();
          final eventId = event['event_id'] as String;
          final payload = event['payload'] as Map<String, dynamic>;
          await db.into(db.inboxEvents).insertOnConflictUpdate(InboxEventsCompanion.insert(cursor: Value(eventCursor), eventId: eventId, eventType: event['event_type'] as String, entityId: event['entity_id'] as String, payloadJson: jsonEncode(payload), occurredAt: DateTime.parse(event['occurred_at'] as String)));
          if (event['event_type'] == 'purchase.created') {
            final items = (payload['items'] as List).cast<Map<String, dynamic>>();
            for (final line in items) {
              await db.into(db.localPurchaseItems).insertOnConflictUpdate(LocalPurchaseItemsCompanion.insert(
                purchaseId: event['entity_id'] as String,
                productId: line['productId'] as String,
                quantity: (line['quantity'] as num).toDouble(),
                unitCost: (line['unitCost'] as num).toDouble(),
              ));
            }
          } else if (event['event_type'] == 'purchase.returned') {
            final purchaseId = payload['purchaseId'] as String;
            final items = (payload['items'] as List).cast<Map<String, dynamic>>();
            for (final item in items) {
              final productId = item['productId'] as String;
              var remaining = (item['quantity'] as num).toDouble();
              final purchaseLines = await (db.select(db.localPurchaseItems)..where((t) => t.purchaseId.equals(purchaseId) & t.productId.equals(productId))..orderBy([(t) => OrderingTerm.asc(t.id)])).get();
              for (final line in purchaseLines) {
                if (remaining <= 0) break;
                final available = line.quantity - line.returnedQuantity;
                if (available <= 0) continue;
                final allocated = remaining < available ? remaining : available;
                await (db.update(db.localPurchaseItems)..where((t) => t.id.equals(line.id))).write(LocalPurchaseItemsCompanion(returnedQuantity: Value(line.returnedQuantity + allocated)));
                remaining -= allocated;
              }
            }
          } else if (event['event_type'] == 'sale.created') {
            final items = (payload['items'] as List).cast<Map<String, dynamic>>();
            for (final line in items) {
              await db.into(db.localSaleItems).insert(LocalSaleItemsCompanion.insert(
                saleId: event['entity_id'] as String,
                productId: line['productId'] as String,
                quantity: (line['quantity'] as num).toDouble(),
                unitPrice: (line['unitPrice'] as num).toDouble(),
              ));
            }
            await db.into(db.localSales).insertOnConflictUpdate(LocalSalesCompanion.insert(id: event['entity_id'] as String, total: (payload['total'] as num).toDouble(), paid: (payload['paid'] as num).toDouble(), paymentMethod: payload['paymentMethod'] as String? ?? 'cash', createdAt: DateTime.parse(event['occurred_at'] as String), syncState: const Value('synced')));
          } else if (event['event_type'] == 'sale.returned') {
            final saleId = payload['saleId'] as String;
            final items = (payload['items'] as List).cast<Map<String, dynamic>>();
            for (final item in items) {
              final productId = item['productId'] as String;
              var remaining = (item['quantity'] as num).toDouble();
              final saleLines = await (db.select(db.localSaleItems)..where((t) => t.saleId.equals(saleId) & t.productId.equals(productId))..orderBy([(t) => OrderingTerm.asc(t.id)])).get();
              for (final line in saleLines) {
                if (remaining <= 0) break;
                final available = line.quantity - line.returnedQuantity;
                if (available <= 0) continue;
                final allocated = remaining < available ? remaining : available;
                await (db.update(db.localSaleItems)..where((t) => t.id.equals(line.id))).write(LocalSaleItemsCompanion(returnedQuantity: Value(line.returnedQuantity + allocated)));
                remaining -= allocated;
              }
            }
          }
          cursor = eventCursor; received++;
        }
        await db.into(db.syncMetadata).insertOnConflictUpdate(SyncMetadataCompanion.insert(key: 'server_cursor', value: cursor.toString()));
      });
      if (data['hasMore'] != true) break;
    }
    return received;
  }
}

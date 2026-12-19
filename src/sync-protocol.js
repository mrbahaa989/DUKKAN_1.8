const ALLOWED_ENTITIES = new Set(['product', 'sale', 'purchase', 'stock-move', 'party', 'payment', 'journal-entry']);
const ALLOWED_OPERATIONS = new Set(['create', 'update', 'delete', 'post', 'void']);
const MAX_BATCH = 100;
const MAX_PAYLOAD_BYTES = 64 * 1024;

export function validateSyncEvent(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'العملية غير صالحة.';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(input.id || ''))) return 'معرّف العملية يجب أن يكون UUID صحيحًا.';
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(String(input.deviceId || ''))) return 'معرّف الجهاز غير صالح.';
  if (!Number.isSafeInteger(input.sequence) || input.sequence < 1) return 'رقم تسلسل العملية يجب أن يكون عددًا صحيحًا موجبًا.';
  if (!ALLOWED_ENTITIES.has(input.entity)) return 'نوع السجل غير مدعوم للمزامنة.';
  if (!ALLOWED_OPERATIONS.has(input.operation)) return 'نوع العملية غير مدعوم للمزامنة.';
  if (typeof input.entityId !== 'string' || input.entityId.length < 1 || input.entityId.length > 100) return 'معرّف السجل غير صالح.';
  if (!input.payload || typeof input.payload !== 'object' || Array.isArray(input.payload)) return 'بيانات العملية يجب أن تكون كائنًا.';
  let bytes;
  try { bytes = Buffer.byteLength(JSON.stringify(input.payload)); } catch { return 'بيانات العملية غير قابلة للقراءة.'; }
  if (bytes > MAX_PAYLOAD_BYTES) return 'حجم العملية أكبر من الحد المسموح (64 كيلوبايت).';
  if (input.createdAt && Number.isNaN(Date.parse(input.createdAt))) return 'تاريخ العملية غير صالح.';
  return null;
}

export function ensureSyncState(data) {
  data.syncEvents ||= [];
  data.syncDevices ||= [];
  data.syncCursor ||= 0;
  return data;
}

export function acceptSyncBatch(data, deviceId, events) {
  ensureSyncState(data);
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(String(deviceId || ''))) return { status: 400, error: 'معرّف الجهاز غير صالح.' };
  if (!Array.isArray(events) || events.length < 1 || events.length > MAX_BATCH) return { status: 400, error: 'أرسل من 1 إلى 100 عملية في الدفعة الواحدة.' };
  const ids = new Set();
  const sequences = new Set();
  for (const event of events) {
    const issue = validateSyncEvent(event);
    if (issue) return { status: 400, error: issue, eventId: event?.id || null };
    if (event.deviceId !== deviceId) return { status: 400, error: 'الجهاز المرسل لا يطابق معرّف العملية.' };
    if (ids.has(event.id) || sequences.has(event.sequence)) return { status: 409, error: 'الدفعة تحتوي على معرّف أو تسلسل مكرر.' };
    ids.add(event.id); sequences.add(event.sequence);
  }
  const known = new Set(data.syncEvents.map((e) => e.id));
  const accepted = [];
  for (const event of events) {
    if (known.has(event.id)) { accepted.push({ id: event.id, duplicate: true }); continue; }
    data.syncCursor += 1;
    data.syncEvents.push({
      id: event.id, deviceId, sequence: event.sequence, entity: event.entity,
      operation: event.operation, entityId: event.entityId, payload: event.payload,
      createdAt: event.createdAt || new Date().toISOString(), receivedAt: new Date().toISOString(),
      cursor: data.syncCursor, status: 'pending_review',
    });
    accepted.push({ id: event.id, duplicate: false, cursor: data.syncCursor, status: 'pending_review' });
  }
  if (data.syncEvents.length > 100_000) data.syncEvents.splice(0, 10_000);
  if (!data.syncDevices.some((d) => d.id === deviceId)) data.syncDevices.push({ id: deviceId, firstSeenAt: new Date().toISOString() });
  return { status: 200, accepted, cursor: data.syncCursor };
}

export function pullSyncEvents(data, after = 0, limit = 100) {
  ensureSyncState(data);
  const cursor = Number(after);
  const take = Number(limit);
  if (!Number.isSafeInteger(cursor) || cursor < 0 || !Number.isInteger(take) || take < 1 || take > 500) {
    return { status: 400, error: 'مؤشر المزامنة أو حجم الدفعة غير صالح.' };
  }
  const events = data.syncEvents.filter((event) => event.cursor > cursor).slice(0, take);
  return { status: 200, events, nextCursor: events.at(-1)?.cursor ?? cursor, serverCursor: data.syncCursor };
}

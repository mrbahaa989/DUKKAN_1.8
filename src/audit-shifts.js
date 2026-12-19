import crypto from 'node:crypto';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export function ensureAuditAndShifts(data) {
  if (!Array.isArray(data.auditLogs)) data.auditLogs = [];
  if (!Array.isArray(data.shifts)) data.shifts = [];
}

export function recordAudit(data, { action, entity, entityId = null, actor = 'system', before = null, after = null, meta = null }) {
  ensureAuditAndShifts(data);
  const entry = {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    action: String(action || ''),
    entity: String(entity || ''),
    entityId: entityId == null ? null : String(entityId),
    actor: String(actor || 'system'),
    before,
    after,
    meta,
  };
  data.auditLogs.unshift(entry);
  if (data.auditLogs.length > 5000) data.auditLogs.length = 5000;
  return entry;
}

export function findOpenShift(data, openedBy = null) {
  ensureAuditAndShifts(data);
  if (openedBy) {
    const byUser = data.shifts.find((s) => s.status === 'open' && s.openedBy === openedBy);
    if (byUser) return byUser;
  }
  return data.shifts.find((s) => s.status === 'open') || null;
}

export function openShift(data, { openingCash = 0, note = '', actor = 'owner' }) {
  ensureAuditAndShifts(data);
  const existing = findOpenShift(data, actor);
  if (existing) {
    return { error: 'Shift is already open', shift: existing };
  }
  const cash = r2(openingCash);
  if (!Number.isFinite(cash) || cash < 0) {
    return { error: 'Invalid opening cash amount' };
  }
  const shift = {
    id: crypto.randomUUID(),
    no: data.shifts.length + 1,
    status: 'open',
    openedBy: actor,
    openedAt: new Date().toISOString(),
    openingCash: cash,
    note: String(note || '').trim().slice(0, 200),
    closedBy: null,
    closedAt: null,
    closingCash: null,
    expectedCash: null,
    variance: null,
    closeNote: '',
  };
  data.shifts.unshift(shift);
  recordAudit(data, {
    action: 'shift.open',
    entity: 'shift',
    entityId: shift.id,
    actor,
    after: { id: shift.id, no: shift.no, openingCash: shift.openingCash },
  });
  return { shift };
}

export function calculateShiftExpectedCash(data, shift) {
  const fromTime = Date.parse(shift.openedAt) || 0;
  const toTime = shift.closedAt ? (Date.parse(shift.closedAt) || Date.now()) : Date.now();
  if (data.booksEnabledAt && shift.openedAt >= data.booksEnabledAt && Array.isArray(data.journalEntries)) {
    // Books mode: the drawer total is the net movement of the cash account (sales, refunds,
    // customer receipts, supplier payments and expenses paid in cash) since the shift opened.
    let net = 0;
    for (const j of data.journalEntries) {
      const at = Date.parse(j.date) || 0;
      if (at < fromTime || at > toTime) continue;
      for (const l of j.lines) if (l.accountCode === '1010') net += (Number(l.debit) || 0) - (Number(l.credit) || 0);
    }
    return r2((Number(shift.openingCash) || 0) + net);
  }
  let cashSales = 0;
  let cashRefunds = 0;

  for (const sale of data.sales || []) {
    const t = Date.parse(sale.at) || 0;
    if (t < fromTime || t > toTime) continue;
    const isCash = (sale.method || 'cash') === 'cash';
    if (!isCash) continue;
    if (sale.refunded) {
      cashRefunds += Number(sale.total) || 0;
    } else {
      cashSales += Number(sale.total) || 0;
    }
  }
  return r2((Number(shift.openingCash) || 0) + cashSales - cashRefunds);
}

export function closeShift(data, { shiftId = null, closingCash = 0, note = '', actor = 'owner' }) {
  ensureAuditAndShifts(data);
  const shift = shiftId
    ? data.shifts.find((s) => s.id === shiftId && s.status === 'open')
    : findOpenShift(data, actor) || findOpenShift(data);

  if (!shift) {
    return { error: 'No open shift found' };
  }
  const counted = r2(closingCash);
  if (!Number.isFinite(counted) || counted < 0) {
    return { error: 'Invalid closing cash amount' };
  }

  const before = { ...shift };
  const expectedCash = calculateShiftExpectedCash(data, shift);
  const variance = r2(counted - expectedCash);

  shift.status = 'closed';
  shift.closedBy = actor;
  shift.closedAt = new Date().toISOString();
  shift.closingCash = counted;
  shift.expectedCash = expectedCash;
  shift.variance = variance;
  shift.closeNote = String(note || '').trim().slice(0, 200);

  recordAudit(data, {
    action: 'shift.close',
    entity: 'shift',
    entityId: shift.id,
    actor,
    before,
    after: {
      status: shift.status,
      closingCash: shift.closingCash,
      expectedCash: shift.expectedCash,
      variance: shift.variance,
    },
  });

  return { shift };
}

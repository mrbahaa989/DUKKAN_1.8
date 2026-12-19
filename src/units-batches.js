import crypto from 'node:crypto';
import { recordAudit } from './audit-shifts.js';

const r3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

export function ensureUnitsAndBatches(data) {
  if (!Array.isArray(data.batches)) data.batches = [];
  for (const pr of data.products || []) {
    if (!Array.isArray(pr.unitConversions)) {
      pr.unitConversions = [];
    }
  }
}

export function setProductUnits(data, { productId, unitConversions = [], actor = 'owner' }) {
  ensureUnitsAndBatches(data);
  const pr = (data.products || []).find((p) => p.id === productId);
  if (!pr) return { error: 'Product not found' };
  if (!Array.isArray(unitConversions)) return { error: 'unitConversions must be an array' };

  const normalized = [];
  for (const u of unitConversions) {
    const name = String(u.name || '').trim().slice(0, 40);
    const factor = r3(u.factor);
    if (!name || !(factor > 0)) {
      return { error: 'Each unit requires a valid name and positive factor' };
    }
    const price = u.price != null && u.price !== '' ? Math.max(0, Number(u.price) || 0) : r3((Number(pr.price) || 0) * factor);
    const barcode = String(u.barcode || '').trim().slice(0, 60);
    normalized.push({ name, factor, price, barcode });
  }

  const before = pr.unitConversions;
  pr.unitConversions = normalized;

  recordAudit(data, {
    action: 'product.units.update',
    entity: 'product',
    entityId: pr.id,
    actor,
    before: { unitConversions: before },
    after: { unitConversions: normalized },
  });

  return { product: pr };
}

export function resolveUnitQty(product, unitName = null, qty = 0) {
  const baseQty = r3(qty);
  if (!unitName || !product || !Array.isArray(product.unitConversions)) {
    return { qtyInBase: baseQty, factor: 1, unitName: product?.unit || 'unit', unitPrice: Number(product?.price) || 0 };
  }
  const found = product.unitConversions.find(
    (u) => String(u.name).toLowerCase() === String(unitName).trim().toLowerCase()
  );
  if (!found) {
    return { qtyInBase: baseQty, factor: 1, unitName: product.unit || 'unit', unitPrice: Number(product.price) || 0 };
  }
  const factor = r3(found.factor || 1);
  return {
    qtyInBase: r3(baseQty * factor),
    factor,
    unitName: found.name,
    unitPrice: found.price != null ? Number(found.price) : r3((Number(product.price) || 0) * factor),
  };
}

export function upsertBatch(data, { productId, batchNo, expiryDate = null, qty = 0, warehouseId = null, actor = 'owner' }) {
  ensureUnitsAndBatches(data);
  const pr = (data.products || []).find((p) => p.id === productId);
  if (!pr) return { error: 'Product not found' };

  const cleanBatch = String(batchNo || '').trim().slice(0, 60);
  if (!cleanBatch) return { error: 'Batch number is required' };

  const addQty = r3(qty);
  if (!Number.isFinite(addQty) || addQty < 0) return { error: 'Invalid batch quantity' };

  const expIso = expiryDate ? String(expiryDate).trim().slice(0, 30) : null;
  const whId = warehouseId || (data.warehouses && data.warehouses[0] && data.warehouses[0].id) || 'wh-main';

  let batch = data.batches.find(
    (b) => b.productId === pr.id && b.batchNo === cleanBatch && b.warehouseId === whId
  );

  if (batch) {
    const beforeQty = batch.qty;
    batch.qty = r3(batch.qty + addQty);
    if (expIso) batch.expiryDate = expIso;
    batch.updatedAt = new Date().toISOString();

    recordAudit(data, {
      action: 'batch.update',
      entity: 'batch',
      entityId: batch.id,
      actor,
      before: { qty: beforeQty },
      after: { qty: batch.qty, expiryDate: batch.expiryDate },
    });
    return { batch };
  }

  batch = {
    id: crypto.randomUUID(),
    productId: pr.id,
    productName: pr.name,
    batchNo: cleanBatch,
    expiryDate: expIso,
    warehouseId: whId,
    qty: addQty,
    createdAt: new Date().toISOString(),
  };
  data.batches.unshift(batch);

  recordAudit(data, {
    action: 'batch.create',
    entity: 'batch',
    entityId: batch.id,
    actor,
    after: batch,
  });

  return { batch };
}

export function consumeBatchFEFO(data, { productId, qty = 0, warehouseId = null }) {
  ensureUnitsAndBatches(data);
  let needed = r3(qty);
  if (!(needed > 0)) return { consumed: [] };

  const candidates = (data.batches || [])
    .filter((b) => b.productId === productId && (!warehouseId || b.warehouseId === warehouseId) && (Number(b.qty) || 0) > 0)
    .sort((a, b) => {
      const ta = a.expiryDate ? Date.parse(a.expiryDate) || Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;
      const tb = b.expiryDate ? Date.parse(b.expiryDate) || Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;
      return ta - tb;
    });

  const consumed = [];
  for (const b of candidates) {
    if (needed <= 0) break;
    const take = Math.min(needed, r3(b.qty));
    b.qty = r3(b.qty - take);
    needed = r3(needed - take);
    consumed.push({ batchId: b.id, batchNo: b.batchNo, expiryDate: b.expiryDate, qty: take });
  }

  return { consumed, remainingUnallocated: needed };
}

export function getExpiringBatches(data, daysAhead = 30) {
  ensureUnitsAndBatches(data);
  const days = Math.max(0, Math.min(3650, Number(daysAhead) || 30));
  const now = Date.now();
  const horizon = now + days * 24 * 60 * 60 * 1000;

  return (data.batches || [])
    .filter((b) => b.expiryDate && (Number(b.qty) || 0) > 0)
    .map((b) => {
      const expMs = Date.parse(b.expiryDate);
      const isExpired = Number.isFinite(expMs) && expMs < now;
      const isExpiringSoon = Number.isFinite(expMs) && expMs >= now && expMs <= horizon;
      return { ...b, isExpired, isExpiringSoon };
    })
    .filter((b) => b.isExpired || b.isExpiringSoon);
}

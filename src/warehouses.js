import crypto from 'node:crypto';
import { recordAudit } from './audit-shifts.js';

const r3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

export function ensureWarehouses(data, lang = 'ar') {
  if (!Array.isArray(data.warehouses)) data.warehouses = [];
  if (!Array.isArray(data.transfers)) data.transfers = [];

  if (data.warehouses.length === 0) {
    data.warehouses.push({
      id: 'wh-main',
      code: 'MAIN',
      name: lang === 'en' ? 'Main Dukkan' : 'دكان رئيسي',
      type: 'warehouse',
      active: true,
      createdAt: new Date().toISOString(),
    });
  }

  const mainId = data.warehouses[0].id;
  const hasTransfers = (data.transfers || []).length > 0;
  for (const pr of data.products || []) {
    if (!pr.stocks || typeof pr.stocks !== 'object') {
      pr.stocks = { [mainId]: r3(pr.stock || 0) };
    } else if (!hasTransfers && pr.stock !== undefined) {
      const otherSum = Object.entries(pr.stocks)
        .filter(([k]) => k !== mainId)
        .reduce((sum, [, v]) => sum + (Number(v) || 0), 0);
      pr.stocks[mainId] = r3(Math.max(0, Number(pr.stock) - otherSum));
    }
    if (hasTransfers) {
      pr.stock = r3(
        Object.values(pr.stocks).reduce((sum, v) => sum + (Number(v) || 0), 0)
      );
    }
  }
}

export function getWarehouseStock(product, warehouseId) {
  if (!product) return 0;
  if (!product.stocks || typeof product.stocks !== 'object') {
    return r3(product.stock || 0);
  }
  return r3(product.stocks[warehouseId] || 0);
}

export function setWarehouseStock(product, warehouseId, qty) {
  if (!product.stocks || typeof product.stocks !== 'object') {
    product.stocks = {};
  }
  product.stocks[warehouseId] = r3(qty);
  product.stock = r3(
    Object.values(product.stocks).reduce((sum, v) => sum + (Number(v) || 0), 0)
  );
}

export function createWarehouse(data, { name, code = '', type = 'warehouse', actor = 'owner' }) {
  ensureWarehouses(data);
  const cleanName = String(name || '').trim().slice(0, 100);
  if (!cleanName) return { error: 'Warehouse name is required' };

  const cleanCode = String(code || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24) || `WH-${data.warehouses.length + 1}`;

  if (data.warehouses.some((w) => w.code === cleanCode)) {
    return { error: 'Warehouse code already exists' };
  }

  const wh = {
    id: crypto.randomUUID(),
    code: cleanCode,
    name: cleanName,
    type: ['warehouse', 'branch', 'damaged'].includes(type) ? type : 'warehouse',
    active: true,
    createdAt: new Date().toISOString(),
  };
  data.warehouses.push(wh);
  recordAudit(data, {
    action: 'warehouse.create',
    entity: 'warehouse',
    entityId: wh.id,
    actor,
    after: wh,
  });
  return { warehouse: wh };
}

export function createTransfer(data, { fromWarehouseId, toWarehouseId, items = [], note = '', actor = 'owner' }) {
  ensureWarehouses(data);
  if (!fromWarehouseId || !toWarehouseId || fromWarehouseId === toWarehouseId) {
    return { error: 'Source and destination warehouses must be different' };
  }
  const fromWh = data.warehouses.find((w) => w.id === fromWarehouseId && w.active !== false);
  const toWh = data.warehouses.find((w) => w.id === toWarehouseId && w.active !== false);
  if (!fromWh || !toWh) {
    return { error: 'Invalid source or destination warehouse' };
  }
  if (!Array.isArray(items) || items.length === 0) {
    return { error: 'Transfer items are required' };
  }

  const normalized = [];
  for (const raw of items) {
    const product = (data.products || []).find((p) => p.id === raw.productId);
    const qty = r3(raw.qty);
    if (!product || !(qty > 0)) {
      return { error: 'Invalid product or quantity in transfer' };
    }
    const available = getWarehouseStock(product, fromWh.id);
    if (available < qty) {
      return { error: `Insufficient stock in ${fromWh.name} for ${product.name}`, code: 'stock' };
    }
    normalized.push({
      productId: product.id,
      name: product.name,
      sku: product.sku || '',
      qty,
      cost: Number(product.cost) || 0,
    });
  }

  // Reserve/deduct from source warehouse immediately on dispatch
  for (const it of normalized) {
    const product = data.products.find((p) => p.id === it.productId);
    const prev = getWarehouseStock(product, fromWh.id);
    setWarehouseStock(product, fromWh.id, r3(prev - it.qty));
    data.moves.unshift({
      id: crypto.randomUUID(),
      productId: product.id,
      type: 'transfer_out',
      warehouseId: fromWh.id,
      toWarehouseId: toWh.id,
      qty: r3(-it.qty),
      cost: it.cost,
      note: String(note || '').trim().slice(0, 160),
      by: actor,
      at: new Date().toISOString(),
    });
  }

  const transfer = {
    id: crypto.randomUUID(),
    no: data.transfers.length + 1,
    fromWarehouseId: fromWh.id,
    fromWarehouseName: fromWh.name,
    toWarehouseId: toWh.id,
    toWarehouseName: toWh.name,
    items: normalized,
    status: 'in_transit',
    note: String(note || '').trim().slice(0, 200),
    createdBy: actor,
    createdAt: new Date().toISOString(),
    receivedBy: null,
    receivedAt: null,
  };

  data.transfers.unshift(transfer);
  recordAudit(data, {
    action: 'transfer.create',
    entity: 'transfer',
    entityId: transfer.id,
    actor,
    after: {
      no: transfer.no,
      from: fromWh.code,
      to: toWh.code,
      itemsCount: normalized.length,
      status: transfer.status,
    },
  });

  return { transfer };
}

export function receiveTransfer(data, { transferId, actor = 'owner' }) {
  ensureWarehouses(data);
  const tr = data.transfers.find((t) => t.id === transferId);
  if (!tr) return { error: 'Transfer not found' };
  if (tr.status !== 'in_transit') return { error: 'Transfer is not in transit' };

  for (const it of tr.items) {
    const product = (data.products || []).find((p) => p.id === it.productId);
    if (!product) continue;
    const prev = getWarehouseStock(product, tr.toWarehouseId);
    setWarehouseStock(product, tr.toWarehouseId, r3(prev + it.qty));
    data.moves.unshift({
      id: crypto.randomUUID(),
      productId: product.id,
      type: 'transfer_in',
      warehouseId: tr.toWarehouseId,
      fromWarehouseId: tr.fromWarehouseId,
      qty: r3(it.qty),
      cost: it.cost,
      note: `Transfer #${tr.no}`,
      by: actor,
      at: new Date().toISOString(),
    });
  }

  tr.status = 'received';
  tr.receivedBy = actor;
  tr.receivedAt = new Date().toISOString();

  recordAudit(data, {
    action: 'transfer.receive',
    entity: 'transfer',
    entityId: tr.id,
    actor,
    after: { no: tr.no, status: tr.status, receivedAt: tr.receivedAt },
  });

  return { transfer: tr };
}

export function rejectTransfer(data, { transferId, reason = '', actor = 'owner' }) {
  ensureWarehouses(data);
  const tr = data.transfers.find((t) => t.id === transferId);
  if (!tr) return { error: 'Transfer not found' };
  if (tr.status !== 'in_transit') return { error: 'Transfer is not in transit' };

  // Return reserved stock back to source warehouse
  for (const it of tr.items) {
    const product = (data.products || []).find((p) => p.id === it.productId);
    if (!product) continue;
    const prev = getWarehouseStock(product, tr.fromWarehouseId);
    setWarehouseStock(product, tr.fromWarehouseId, r3(prev + it.qty));
    data.moves.unshift({
      id: crypto.randomUUID(),
      productId: product.id,
      type: 'transfer_return',
      warehouseId: tr.fromWarehouseId,
      qty: r3(it.qty),
      cost: it.cost,
      note: `Rejected transfer #${tr.no}${reason ? ': ' + reason : ''}`,
      by: actor,
      at: new Date().toISOString(),
    });
  }

  tr.status = 'rejected';
  tr.rejectedBy = actor;
  tr.rejectedAt = new Date().toISOString();
  tr.rejectReason = String(reason || '').trim().slice(0, 200);

  recordAudit(data, {
    action: 'transfer.reject',
    entity: 'transfer',
    entityId: tr.id,
    actor,
    after: { no: tr.no, status: tr.status, reason: tr.rejectReason },
  });

  return { transfer: tr };
}

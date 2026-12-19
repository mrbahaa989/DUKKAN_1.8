import crypto from "crypto";
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const round2 = (n) => Number(num(n, 0).toFixed(2));
const r3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

function ensureInventoryData(data) {
  for (const k of ["warehouses", "products", "moves", "stockTransfers", "stockAdjustments", "auditLogs"]) {
    if (!Array.isArray(data[k])) data[k] = [];
  }
  if (!data.warehouses.length) {
    data.warehouses.push({ id: "wh-main", code: "WH-01", name: "Main Warehouse", active: true });
  }
}

function logInvAudit(data, actor, action, entity, entityId, after) {
  data.auditLogs.unshift({
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    action,
    entity,
    entityId,
    actor,
    after
  });
}

function getWarehouseQty(product, warehouseId) {
  if (product && product.warehouseStock && typeof product.warehouseStock === "object") {
    if (warehouseId in product.warehouseStock) return num(product.warehouseStock[warehouseId], 0);
  }
  return warehouseId === "wh-main" ? num(product.stock, 0) : 0;
}

function setWarehouseQty(product, warehouseId, qty) {
  if (!product.warehouseStock || typeof product.warehouseStock !== "object") {
    product.warehouseStock = { "wh-main": r3(num(product.stock, 0)) };
  }
  product.warehouseStock[warehouseId] = r3(qty);
  product.stock = r3(Object.values(product.warehouseStock).reduce((s, v) => s + num(v, 0), 0));
}

function createStockTransfer(data, { productId, fromWarehouseId, toWarehouseId, qty, note = "", actor = "inventory" }) {
  ensureInventoryData(data);
  const transferQty = r3(num(qty, 0));
  if (!productId || !fromWarehouseId || !toWarehouseId || transferQty <= 0) {
    const err = new Error("productId, fromWarehouseId, toWarehouseId, and positive qty are required");
    err.statusCode = 400;
    throw err;
  }
  if (fromWarehouseId === toWarehouseId) {
    const err = new Error("Source and destination warehouses must be different");
    err.statusCode = 400;
    throw err;
  }
  const prod = data.products.find((p) => p.id === productId || p.sku === productId);
  if (!prod) {
    const err = new Error("Product not found");
    err.statusCode = 404;
    throw err;
  }
  const fromWh = data.warehouses.find((w) => w.id === fromWarehouseId || w.code === fromWarehouseId);
  const toWh = data.warehouses.find((w) => w.id === toWarehouseId || w.code === toWarehouseId);
  if (!fromWh || !toWh) {
    const err = new Error("Warehouse not found");
    err.statusCode = 404;
    throw err;
  }
  const available = getWarehouseQty(prod, fromWh.id);
  if (available < transferQty) {
    const err = new Error(`Insufficient stock in ${fromWh.id}: available=${available}, requested=${transferQty}`);
    err.statusCode = 409;
    throw err;
  }
  const destQty = getWarehouseQty(prod, toWh.id);
  setWarehouseQty(prod, fromWh.id, available - transferQty);
  setWarehouseQty(prod, toWh.id, destQty + transferQty);

  const transfer = {
    id: crypto.randomUUID(),
    no: data.stockTransfers.length + 1,
    productId: prod.id,
    fromWarehouseId: fromWh.id,
    toWarehouseId: toWh.id,
    qty: transferQty,
    note,
    createdAt: new Date().toISOString(),
    createdBy: actor
  };
  data.stockTransfers.push(transfer);
  data.moves.push({
    id: crypto.randomUUID(),
    type: "transfer",
    productId: prod.id,
    fromWarehouseId: fromWh.id,
    toWarehouseId: toWh.id,
    qty: transferQty,
    refId: transfer.id,
    at: transfer.createdAt
  });
  logInvAudit(data, actor, "stock.transfer", "stock_transfer", transfer.id, {
    no: transfer.no,
    productId: prod.id,
    from: fromWh.id,
    to: toWh.id,
    qty: transferQty
  });
  return transfer;
}

function createStockAdjustment(data, { productId, warehouseId = "wh-main", deltaQty, reason = "Stock count adjustment", actor = "inventory" }) {
  ensureInventoryData(data);
  const delta = r3(num(deltaQty, 0));
  if (!productId || delta === 0) {
    const err = new Error("productId and non-zero deltaQty are required");
    err.statusCode = 400;
    throw err;
  }
  const prod = data.products.find((p) => p.id === productId || p.sku === productId);
  if (!prod) {
    const err = new Error("Product not found");
    err.statusCode = 404;
    throw err;
  }
  const wh = data.warehouses.find((w) => w.id === warehouseId || w.code === warehouseId) || { id: warehouseId };
  const current = getWarehouseQty(prod, wh.id);
  const nextQty = r3(current + delta);
  if (nextQty < 0) {
    const err = new Error(`Adjustment would result in negative stock: ${nextQty}`);
    err.statusCode = 409;
    throw err;
  }
  setWarehouseQty(prod, wh.id, nextQty);

  const adj = {
    id: crypto.randomUUID(),
    no: data.stockAdjustments.length + 1,
    productId: prod.id,
    warehouseId: wh.id,
    deltaQty: delta,
    newQty: nextQty,
    reason,
    createdAt: new Date().toISOString(),
    createdBy: actor
  };
  data.stockAdjustments.push(adj);
  data.moves.push({
    id: crypto.randomUUID(),
    type: "adjustment",
    productId: prod.id,
    warehouseId: wh.id,
    qty: delta,
    refId: adj.id,
    at: adj.createdAt
  });
  logInvAudit(data, actor, "stock.adjust", "stock_adjustment", adj.id, {
    no: adj.no,
    productId: prod.id,
    warehouseId: wh.id,
    deltaQty: delta,
    newQty: nextQty
  });
  return adj;
}

function getInventorySummary(data) {
  ensureInventoryData(data);
  const items = data.products.map((p) => {
    const totalStock = r3(num(p.stock, 0));
    const minStock = num(p.minStock ?? p.reorderLevel ?? 0, 0);
    return {
      id: p.id,
      name: p.name || p.title || p.id,
      sku: p.sku || null,
      totalStock,
      minStock,
      lowStock: minStock > 0 && totalStock <= minStock,
      warehouseStock: p.warehouseStock || { "wh-main": totalStock }
    };
  });
  return {
    warehousesCount: data.warehouses.length,
    productsCount: items.length,
    lowStockCount: items.filter((i) => i.lowStock).length,
    items
  };
}

function readBody(req) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  return new Promise((res, rej) => {
    let s = "";
    req.on("data", (c) => { s += c.toString("utf8"); });
    req.on("end", () => {
      if (!s.trim()) return res({});
      try { res(JSON.parse(s)); } catch (e) { rej(e); }
    });
    req.on("error", rej);
  });
}

function sendJson(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function mountInventoryRoutes(_app, ctx) {
  const load = typeof ctx.loadData === "function" ? ctx.loadData : () => ctx.data;
  const save = typeof ctx.saveData === "function" ? ctx.saveData : () => {};

  return async function handleInventory(req, res) {
    const urlPath = (req.url || "").split("?")[0];
    if (!urlPath.startsWith("/api/erp/")) return false;
    const data = load();
    ensureInventoryData(data);
    const actor = (req.user && (req.user.username || req.user.id)) || req.headers["x-actor"] || "inventory";

    try {
      if (req.method === "GET" && urlPath === "/api/erp/warehouses") {
        sendJson(res, 200, { ok: true, items: data.warehouses });
        return true;
      }
      if (req.method === "POST" && urlPath === "/api/erp/warehouses") {
        const b = await readBody(req);
        if (!b.name) {
          sendJson(res, 400, { ok: false, error: "Warehouse name is required" });
          return true;
        }
        const wh = {
          id: b.id || ("wh-" + crypto.randomBytes(3).toString("hex")),
          code: b.code || ("WH-" + (data.warehouses.length + 1)),
          name: String(b.name),
          active: b.active !== false
        };
        data.warehouses.push(wh);
        logInvAudit(data, actor, "warehouse.create", "warehouse", wh.id, { code: wh.code, name: wh.name });
        save(data);
        sendJson(res, 201, { ok: true, warehouse: wh });
        return true;
      }
      if (req.method === "POST" && urlPath === "/api/erp/stock-transfers") {
        const b = await readBody(req);
        const transfer = createStockTransfer(data, { ...b, actor });
        save(data);
        sendJson(res, 201, { ok: true, transfer });
        return true;
      }
      if (req.method === "POST" && urlPath === "/api/erp/stock-adjustments") {
        const b = await readBody(req);
        const adjustment = createStockAdjustment(data, { ...b, actor });
        save(data);
        sendJson(res, 201, { ok: true, adjustment });
        return true;
      }
      if (req.method === "GET" && urlPath === "/api/erp/inventory-summary") {
        sendJson(res, 200, { ok: true, summary: getInventorySummary(data) });
        return true;
      }
      return false;
    } catch (err) {
      sendJson(res, err.statusCode || 400, { ok: false, error: err.message || "Bad request" });
      return true;
    }
  };
}

export { mountInventoryRoutes, ensureInventoryData, createStockTransfer, createStockAdjustment, getInventorySummary };

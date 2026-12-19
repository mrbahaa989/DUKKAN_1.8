import crypto from "crypto";
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

function ensureErpCollections(data) {
  for (const k of ["purchases","purchaseOrders","purchaseReturns","salesOrders","salesReturns","sales","moves","parties","products","warehouses","auditLogs"]) {
    if (!Array.isArray(data[k])) data[k] = [];
  }
  if (!data.settings || typeof data.settings !== "object") data.settings = {};
}

function adjustWarehouseStock(data, product, warehouseId, deltaQty) {
  const whId = warehouseId || (data.warehouses[0] && data.warehouses[0].id) || "wh-main";
  product.stocks = product.stocks || {};
  const next = num(product.stocks[whId], 0) + deltaQty;
  if (!data.settings.allowNegative && next < 0) {
    const e = new Error("Insufficient stock");
    e.statusCode = 400;
    throw e;
  }
  product.stocks[whId] = next;
  product.stock = Object.values(product.stocks).reduce((a, b) => a + num(b, 0), 0);
  return whId;
}

function applyPartyBalance(data, partyId, delta, force = false) {
  if (!partyId) return null;
  const p = data.parties.find((x) => x.id === partyId);
  if (!p) {
    const e = new Error("Party not found");
    e.statusCode = 404;
    throw e;
  }
  const next = num(p.balance, 0) + delta;
  const lim = num(p.creditLimit, 0);
  if (!force && lim > 0 && next > lim) {
    const e = new Error("Credit limit exceeded");
    e.statusCode = 400;
    throw e;
  }
  p.balance = next;
  return p;
}

function logAudit(data, actor, action, entity, entityId, after) {
  data.auditLogs.unshift({
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    action,
    entity,
    entityId,
    actor: actor || "owner",
    before: null,
    after: after || null,
    meta: null
  });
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

function json(res, code, obj) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
}

function normLines(lines, data) {
  if (!Array.isArray(lines) || !lines.length) {
    const e = new Error("Items required");
    e.statusCode = 400;
    throw e;
  }
  return lines.map((l) => {
    const prod = data.products.find((p) => p.id === l.productId || p.sku === l.sku);
    if (!prod) {
      const e = new Error("Product not found");
      e.statusCode = 404;
      throw e;
    }
    const qty = num(l.qty, 0);
    if (qty <= 0) {
      const e = new Error("Invalid qty");
      e.statusCode = 400;
      throw e;
    }
    const price = l.price !== undefined ? num(l.price, 0) : num(l.cost !== undefined ? l.cost : prod.cost, 0);
    const cost = l.cost !== undefined ? num(l.cost, price) : num(prod.cost, price);
    const discount = Math.max(0, num(l.discount, 0));
    return {
      productId: prod.id,
      name: prod.name || "",
      sku: prod.sku || "",
      qty,
      price,
      cost,
      discount,
      total: Math.max(0, qty * price - discount),
      _product: prod
    };
  });
}


function postErpJournalEntry(data, refKey, memo, lines) {
  if (!Array.isArray(data.accounts) || !data.accounts.length) return;
  if (!Array.isArray(data.journalEntries)) data.journalEntries = [];
  if (refKey && data.journalEntries.some((j) => j.syncRef === refKey)) return;
  const clean = (lines || [])
    .map((l) => ({
      accountCode: String(l.accountCode),
      debit: round2(num(l.debit, 0)),
      credit: round2(num(l.credit, 0)),
      memo: l.memo || memo
    }))
    .filter((l) => l.debit > 0 || l.credit > 0);
  if (clean.length < 2) return;
  const sumD = round2(clean.reduce((s, l) => s + l.debit, 0));
  const sumC = round2(clean.reduce((s, l) => s + l.credit, 0));
  if (sumD <= 0 || Math.abs(sumD - sumC) > 0.009) return;
  for (const l of clean) {
    const acc = data.accounts.find((a) => a.code === l.accountCode);
    if (acc) {
      const delta = acc.normalSide === "credit" ? (l.credit - l.debit) : (l.debit - l.credit);
      acc.balance = round2(num(acc.balance, 0) + delta);
    }
  }
  data.journalEntries.push({
    id: crypto.randomUUID(),
    no: data.journalEntries.length + 1,
    date: new Date().toISOString(),
    memo,
    syncRef: refKey || null,
    lines: clean,
    totalDebit: sumD,
    totalCredit: sumC
  });
}

function mountSalesPurchasesRoutes(_app, ctx) {
  const load = typeof ctx.loadData === "function" ? ctx.loadData : () => ctx.data;
  const save = typeof ctx.saveData === "function" ? ctx.saveData : () => {};
  return async function handleSalesPurchases(req, res) {
    const p = (req.url || "").split("?")[0];
    if (!p.startsWith("/api/erp/")) return false;
    const data = load();
    ensureErpCollections(data);
    const actor = (req.user && (req.user.username || req.user.id)) || req.headers["x-actor"] || "owner";
    try {
      if (req.method === "GET" && p === "/api/erp/overview") {
        json(res, 200, {
          ok: true,
          counts: {
            purchaseOrders: data.purchaseOrders.length,
            purchases: data.purchases.length,
            purchaseReturns: data.purchaseReturns.length,
            salesOrders: data.salesOrders.length,
            salesReturns: data.salesReturns.length,
            sales: data.sales.length
          }
        });
        return true;
      }
      if (req.method === "POST" && p === "/api/erp/purchases") {
        const b = await readBody(req);
        const lines = normLines(b.items || b.lines, data);
        const subtotal = lines.reduce((s, x) => s + x.total, 0);
        const discount = Math.max(0, num(b.discount, 0));
        const taxRate = b.taxRate !== undefined ? num(b.taxRate, 0) : num(data.settings.taxRate, 0);
        const tax = Number(((Math.max(0, subtotal - discount) * taxRate) / 100).toFixed(2));
        const total = Number((Math.max(0, subtotal - discount) + tax).toFixed(2));
        const paid = Math.max(0, num(b.paid, 0));
        const due = Math.max(0, total - paid);
        const partyId = b.supplierId || b.partyId || null;
        if (partyId && due > 0) applyPartyBalance(data, partyId, due, Boolean(b.force));
        const now = new Date().toISOString();
        const id = crypto.randomUUID();
        const items = lines.map((x) => {
          const whId = adjustWarehouseStock(data, x._product, b.warehouseId, x.qty);
          if (num(x.cost, 0) > 0) x._product.cost = num(x.cost, x._product.cost);
          data.moves.push({ id: crypto.randomUUID(), productId: x.productId, type: "purchase", refId: id, warehouseId: whId, qty: x.qty, cost: x.cost, note: b.note || "Purchase invoice", by: actor, at: now });
          return { productId: x.productId, name: x.name, sku: x.sku, qty: x.qty, cost: x.cost, discount: x.discount, total: x.total };
        });
        const inv = { id, no: data.purchases.length + 1, supplierId: partyId, warehouseId: b.warehouseId || (data.warehouses[0] && data.warehouses[0].id) || "wh-main", items, subtotal, discount, tax, total, paid, due, createdBy: actor, createdAt: now };
        data.purchases.push(inv);
        if (total > 0) {
          const pLines = [{ accountCode: "1140", debit: total, credit: 0 }];
          if (paid > 0) pLines.push({ accountCode: "1010", debit: 0, credit: paid });
          if (due > 0) pLines.push({ accountCode: "2010", debit: 0, credit: due });
          postErpJournalEntry(data, "erp-pur-" + id, "Purchase Invoice #" + inv.no, pLines);
        }
        logAudit(data, actor, "purchase.create", "purchase", id, { no: inv.no, total, due });
        save(data);
        json(res, 201, { ok: true, invoice: inv });
        return true;
      }
      if (req.method === "POST" && p === "/api/erp/purchases/return") {
        const b = await readBody(req);
        const lines = normLines(b.items || b.lines, data);
        const total = lines.reduce((s, x) => s + x.total, 0);
        const partyId = b.supplierId || b.partyId || null;
        if (partyId && total > 0) applyPartyBalance(data, partyId, -total, true);
        const now = new Date().toISOString();
        const id = crypto.randomUUID();
        const items = lines.map((x) => {
          const whId = adjustWarehouseStock(data, x._product, b.warehouseId, -x.qty);
          data.moves.push({ id: crypto.randomUUID(), productId: x.productId, type: "purchase_return", refId: id, warehouseId: whId, qty: x.qty, cost: x.cost, note: b.reason || b.note || "Purchase return", by: actor, at: now });
          return { productId: x.productId, name: x.name, sku: x.sku, qty: x.qty, cost: x.cost, total: x.total };
        });
        const ret = { id, no: data.purchaseReturns.length + 1, purchaseId: b.purchaseId || null, supplierId: partyId, warehouseId: b.warehouseId || (data.warehouses[0] && data.warehouses[0].id) || "wh-main", items, total, reason: b.reason || b.note || "", createdBy: actor, createdAt: now };
        data.purchaseReturns.push(ret);
        if (total > 0) {
          const creditAcc = partyId ? "2010" : "1010";
          postErpJournalEntry(data, "erp-pret-" + id, "Purchase Return #" + ret.no, [
            { accountCode: creditAcc, debit: total, credit: 0 },
            { accountCode: "1140", debit: 0, credit: total }
          ]);
        }
        logAudit(data, actor, "purchase_return.create", "purchase_return", id, { no: ret.no, total });
        save(data);
        json(res, 201, { ok: true, returnInvoice: ret });
        return true;
      }
      if (req.method === "POST" && p === "/api/erp/sales/invoice") {
        const b = await readBody(req);
        const lines = normLines(b.items || b.lines, data);
        const subtotal = lines.reduce((s, x) => s + x.total, 0);
        const paid = Math.max(0, num(b.paid, subtotal));
        const due = Math.max(0, subtotal - paid);
        const partyId = b.customerId || b.partyId || null;
        if (partyId && due > 0) applyPartyBalance(data, partyId, due, Boolean(b.force));
        const now = new Date().toISOString();
        const id = crypto.randomUUID();
        const items = lines.map((x) => {
          const whId = adjustWarehouseStock(data, x._product, b.warehouseId, -x.qty);
          data.moves.push({ id: crypto.randomUUID(), productId: x.productId, type: "sale", refId: id, warehouseId: whId, qty: x.qty, cost: x.cost, note: b.note || "ERP Sales invoice", by: actor, at: now });
          return { productId: x.productId, name: x.name, qty: x.qty, price: x.price, cost: x.cost, total: x.total };
        });
        const inv = { id, no: data.sales.length + 1, customerId: partyId, items, subtotal, total: subtotal, paid, due, by: actor, at: now, refunded: false };
        data.sales.push(inv);
        if (subtotal > 0) {
          const sLines = [];
          if (paid > 0) sLines.push({ accountCode: "1010", debit: paid, credit: 0 });
          if (due > 0) sLines.push({ accountCode: "1120", debit: due, credit: 0 });
          sLines.push({ accountCode: "4010", debit: 0, credit: subtotal });
          postErpJournalEntry(data, "erp-sale-" + id, "ERP Sales Invoice #" + inv.no, sLines);
          const cogs = round2(items.reduce((s, x) => s + num(x.cost, 0) * num(x.qty, 0), 0));
          if (cogs > 0) {
            postErpJournalEntry(data, "erp-cogs-" + id, "COGS Sales #" + inv.no, [
              { accountCode: "5010", debit: cogs, credit: 0 },
              { accountCode: "1140", debit: 0, credit: cogs }
            ]);
          }
        }
        logAudit(data, actor, "sale.create", "sale", id, { no: inv.no, total: inv.total, due });
        save(data);
        json(res, 201, { ok: true, invoice: inv });
        return true;
      }
      if (req.method === "POST" && p === "/api/erp/sales/return") {
        const b = await readBody(req);
        const lines = normLines(b.items || b.lines, data);
        const total = lines.reduce((s, x) => s + x.total, 0);
        const partyId = b.customerId || b.partyId || null;
        if (partyId && total > 0) applyPartyBalance(data, partyId, -total, true);
        const now = new Date().toISOString();
        const id = crypto.randomUUID();
        const items = lines.map((x) => {
          const whId = adjustWarehouseStock(data, x._product, b.warehouseId, x.qty);
          data.moves.push({ id: crypto.randomUUID(), productId: x.productId, type: "sale_return", refId: id, warehouseId: whId, qty: x.qty, cost: x.cost, note: b.reason || b.note || "Sales return", by: actor, at: now });
          return { productId: x.productId, name: x.name, qty: x.qty, price: x.price, total: x.total };
        });
        if (b.saleId) {
          const s0 = data.sales.find((s) => s.id === b.saleId);
          if (s0) { s0.refunded = true; s0.refundedAt = now; }
        }
        const ret = { id, no: data.salesReturns.length + 1, saleId: b.saleId || null, customerId: partyId, warehouseId: b.warehouseId || (data.warehouses[0] && data.warehouses[0].id) || "wh-main", items, total, reason: b.reason || b.note || "", createdBy: actor, createdAt: now };
        data.salesReturns.push(ret);
        const rTotal = round2(num(ret.total, 0));
        if (rTotal > 0) {
          const debitAcc = ret.customerId ? "1120" : "1010";
          postErpJournalEntry(data, "erp-sret-" + ret.id, "ERP Sales Return #" + ret.no, [
            { accountCode: "4010", debit: rTotal, credit: 0 },
            { accountCode: debitAcc, debit: 0, credit: rTotal }
          ]);
          const rItems = Array.isArray(ret.items) ? ret.items : [];
          const rCogs = round2(rItems.reduce((s, x) => s + num(x.cost, 0) * num(x.qty, 0), 0));
          if (rCogs > 0) {
            postErpJournalEntry(data, "erp-sret-cogs-" + ret.id, "COGS Return #" + ret.no, [
              { accountCode: "1140", debit: rCogs, credit: 0 },
              { accountCode: "5010", debit: 0, credit: rCogs }
            ]);
          }
        }
        logAudit(data, actor, "sale_return.create", "sale_return", id, { no: ret.no, total });
        save(data);
        json(res, 201, { ok: true, returnInvoice: ret });
        return true;
      }
      return false;
    } catch (err) {
      json(res, err.statusCode || 400, { ok: false, error: err.message || "Bad request" });
      return true;
    }
  };
}

export { mountSalesPurchasesRoutes, ensureErpCollections, adjustWarehouseStock, applyPartyBalance, logAudit };

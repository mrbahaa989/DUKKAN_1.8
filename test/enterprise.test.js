import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ensureAuditAndShifts,
  recordAudit,
  findOpenShift,
  openShift,
  calculateShiftExpectedCash,
  closeShift,
} from '../src/audit-shifts.js';
import {
  ensureParties,
  upsertParty,
  checkCreditLimit,
  recordLedgerEntry,
  getPartyStatement,
} from '../src/parties.js';
import {
  getProfitSummary,
  getProductPerformance,
  productPerformanceToCsv,
} from '../src/reports.js';
import {
  ensureUnitsAndBatches,
  setProductUnits,
  resolveUnitQty,
  upsertBatch,
  consumeBatchFEFO,
  getExpiringBatches,
} from '../src/units-batches.js';
import {
  ensureWarehouses,
  getWarehouseStock,
  setWarehouseStock,
  createWarehouse,
  createTransfer,
  receiveTransfer,
  rejectTransfer,
} from '../src/warehouses.js';

function makeData() {
  return {
    products: [
      { id: 'p1', name: 'سكر', barcode: '1001', unit: 'unit', cost: 20, price: 25, stock: 50 },
      { id: 'p2', name: 'شاي', barcode: '1002', unit: 'unit', cost: 30, price: 40, stock: 20 },
    ],
    sales: [
      {
        id: 's1',
        total: 100,
        cash: 100,
        change: 0,
        items: [{ productId: 'p1', qty: 4, price: 25, cost: 20 }],
      },
    ],
    expenses: [{ id: 'e1', amount: 15, note: 'كهرباء' }],
    moves: [],
  };
}

test('enterprise: audit logs and shift cash flow', () => {
  const data = makeData();
  ensureAuditAndShifts(data);

  recordAudit(data, {
    action: 'create',
    entity: 'product',
    entityId: 'p1',
    actor: 'owner',
    after: { name: 'سكر' },
  });
  assert.equal(data.auditLogs.length, 1);

  const openedRes = openShift(data, { openingCash: 200, note: 'وردية صباحية', actor: 'owner' });
  const shift = openedRes?.shift || openedRes;
  assert.ok(shift && shift.id);

  const currentOpen = findOpenShift(data);
  assert.equal(currentOpen.id, shift.id);

  const expected = calculateShiftExpectedCash(data, currentOpen);
  assert.equal(typeof expected, 'number');

  const closedRes = closeShift(data, { shiftId: shift.id, closingCash: expected, note: 'إغلاق سليم', actor: 'owner' });
  const closed = closedRes?.shift || closedRes;
  assert.ok(closed);
  assert.equal(findOpenShift(data), null);
});

test('enterprise: multi-warehouse creation, transfer, receive, and reject', () => {
  const data = makeData();
  const mainRes = ensureWarehouses(data, 'ar');
  const main = mainRes?.warehouse || mainRes || data.warehouses?.[0];
  assert.ok(main && main.id);

  const branchRes = createWarehouse(data, { name: 'فرع الدقي', code: 'DOKKI-01', type: 'branch', actor: 'owner' });
  const branch = branchRes?.warehouse || branchRes;
  assert.ok(branch && branch.id);

  setWarehouseStock(data.products[0], main.id, 40);
  assert.equal(getWarehouseStock(data.products[0], main.id), 40);

  const trRes = createTransfer(data, {
    fromWarehouseId: main.id,
    toWarehouseId: branch.id,
    items: [{ productId: 'p1', qty: 10 }],
    note: 'تحويل فرع',
    actor: 'owner',
  });
  const tr = trRes?.transfer || trRes;
  assert.ok(tr && tr.id);

  const received = receiveTransfer(data, { transferId: tr.id, actor: 'owner' });
  assert.ok(received);
  assert.equal(getWarehouseStock(data.products[0], branch.id), 10);

  const tr2Res = createTransfer(data, {
    fromWarehouseId: main.id,
    toWarehouseId: branch.id,
    items: [{ productId: 'p1', qty: 5 }],
    actor: 'owner',
  });
  const tr2 = tr2Res?.transfer || tr2Res;
  const rejected = rejectTransfer(data, { transferId: tr2.id, reason: 'فائض', actor: 'owner' });
  assert.ok(rejected);
});

test('enterprise: parties, credit limit, ledger entries, and statement', () => {
  const data = makeData();
  ensureParties(data);

  const custRes = upsertParty(data, {
    type: 'customer',
    name: 'عميل تجريبي',
    phone: '01000000000',
    creditLimit: 500,
    openingBalance: 100,
    actor: 'owner',
  });
  const cust = custRes?.party || custRes;
  assert.ok(cust && cust.id);

  const okCheck = checkCreditLimit(data, cust.id, 200);
  assert.equal(okCheck.ok, true);

  const overCheck = checkCreditLimit(data, cust.id, 600);
  assert.equal(overCheck.ok, false);

  const entryRes = recordLedgerEntry(data, {
    partyId: cust.id,
    kind: 'payment',
    amount: 50,
    ref: 'PAY-1',
    note: 'دفعة نقدية',
    actor: 'owner',
  });
  assert.ok(entryRes && (entryRes.entry || entryRes.party));

  const stmt = getPartyStatement(data, cust.id);
  assert.ok(stmt && stmt.party);
});

test('enterprise: units conversion, FEFO batches, and expiry alerts', () => {
  const data = makeData();
  ensureUnitsAndBatches(data);

  const setRes = setProductUnits(data, {
    productId: 'p1',
    unitConversions: [{ name: 'كرتونة', factor: 12 }],
    actor: 'owner',
  });
  assert.ok(setRes && setRes.product);

  const resolved = resolveUnitQty(setRes.product, 'كرتونة', 2);
  assert.ok(resolved && typeof resolved === 'object');
  assert.equal(resolved.factor, 12);
  assert.equal(resolved.qtyInBase, 24);

  const soonDate = new Date(Date.now() + 5 * 86400 * 1000).toISOString().slice(0, 10);
  const batchRes = upsertBatch(data, {
    productId: 'p1',
    batchNo: 'B-101',
    expiryDate: soonDate,
    qty: 15,
    actor: 'owner',
  });
  assert.ok(batchRes && batchRes.batch);

  const expiring = getExpiringBatches(data, 30);
  assert.ok(Array.isArray(expiring));
  assert.ok(expiring.length >= 1);

  const consumed = consumeBatchFEFO(data, { productId: 'p1', qty: 5 });
  assert.ok(consumed && Array.isArray(consumed.consumed));
});

test('enterprise: profit summary, product performance, and CSV export', () => {
  const data = makeData();
  const summary = getProfitSummary(data);
  assert.ok(summary && typeof summary === 'object');

  const perf = getProductPerformance(data);
  assert.ok(Array.isArray(perf));

  const csv = productPerformanceToCsv(perf);
  assert.equal(typeof csv, 'string');
  assert.ok(csv.length > 0);
});

test("api: transfers receive/reject and party statement", async () => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { createApp } = await import("../src/app.js");
  const { createSession, hashPassword } = await import("../src/auth.js");

  let app = null;


    let dataDir = null;


  try {


    dataDir = mkdtempSync(join(tmpdir(), "dukkan-ent-"));
    app = createApp({ dataDir });
  const port = await app.start(0);
  const base = "http://127.0.0.1:" + port;

  if (!app.data.admin) app.data.admin = hashPassword("OwnerPass123!");
  const admin = app.data.admin;
  const passwordHash = typeof admin === "string" ? admin : (admin?.hash || "");
  const token = createSession(app.data.meta.secret, passwordHash, "owner");
  const ownerCookie = "dukkan_session=" + token;
  const headers = { "content-type": "application/json", cookie: ownerCookie };

    const pRes = await fetch(base + "/api/products", {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "Test Item", price: 50, cost: 30, stock: 20, barcode: "TR-100" })
    });
    const prod = await pRes.json();
    const productId = prod.id || prod.product?.id;

    const w1Res = await fetch(base + "/api/warehouses", {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "Main WH", code: "WH1" })
    });
    const w2Res = await fetch(base + "/api/warehouses", {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "Branch WH", code: "WH2" })
    });
    const w1Data = await w1Res.json();
    const w1 = w1Data.warehouse || w1Data;
    const w2Data = await w2Res.json();
    const w2 = w2Data.warehouse || w2Data;

    const storeProd = app.data.products.find((p) => p.id === productId) || (prod.product || prod);
    setWarehouseStock(storeProd, w1.id, 20);
    const tr1Res = await fetch(base + "/api/transfers", {
      method: "POST",
      headers,
      body: JSON.stringify({ fromWarehouseId: w1.id, toWarehouseId: w2.id, items: [{ productId, qty: 3 }] })
    });
    const tr1Data = await tr1Res.json();
    const tr1 = tr1Data.transfer || tr1Data;
    const recRes = await fetch(base + "/api/transfers/" + encodeURIComponent(tr1.id) + "/receive", {
      method: "POST",
      headers,
      body: JSON.stringify({})
    });
    assert.equal(recRes.ok, true);

    const tr2Res = await fetch(base + "/api/transfers", {
      method: "POST",
      headers,
      body: JSON.stringify({ fromWarehouseId: w1.id, toWarehouseId: w2.id, items: [{ productId, qty: 2 }] })
    });
    const tr2Data = await tr2Res.json();
    const tr2 = tr2Data.transfer || tr2Data;
    const rejRes = await fetch(base + "/api/transfers/" + encodeURIComponent(tr2.id) + "/reject", {
      method: "POST",
      headers,
      body: JSON.stringify({ reason: "Damaged" })
    });
    assert.equal(rejRes.ok, true);

    const partyRes = await fetch(base + "/api/parties", {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "Client A", type: "customer", creditLimit: 500 })
    });
    const partyData = await partyRes.json();
    const party = partyData.party || partyData;
    await fetch(base + "/api/parties/" + encodeURIComponent(party.id) + "/ledger", {
      method: "POST",
      headers,
      body: JSON.stringify({ type: "debit", amount: 120, note: "Invoice" })
    });
    const stmtRes = await fetch(base + "/api/parties/" + encodeURIComponent(party.id) + "/statement", {
      headers: { cookie: ownerCookie }
    });
    assert.equal(stmtRes.ok, true);
    const stmt = await stmtRes.json();
    assert.ok(stmt);
  } finally {
    if (app) await app.stop();
    if (dataDir) rmSync(dataDir, { recursive: true, force: true });
  }
});

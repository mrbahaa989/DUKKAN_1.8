import crypto from "crypto";
import { ensureErpCollections, logAudit } from "./erp-sales-purchases.js";
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const round2 = (n) => Number(num(n, 0).toFixed(2));

const DEFAULT_ACCOUNTS = [
  { code: "1010", name: "Cash & Bank", type: "asset", normalSide: "debit" },
  { code: "1120", name: "Accounts Receivable", type: "asset", normalSide: "debit" },
  { code: "1140", name: "Inventory", type: "asset", normalSide: "debit" },
  { code: "2010", name: "Accounts Payable", type: "liability", normalSide: "credit" },
  { code: "2150", name: "Tax Payable", type: "liability", normalSide: "credit" },
  { code: "3010", name: "Owner Equity", type: "equity", normalSide: "credit" },
  { code: "4010", name: "Sales Revenue", type: "revenue", normalSide: "credit" },
  { code: "5010", name: "Cost of Goods Sold", type: "expense", normalSide: "debit" },
  { code: "5110", name: "Operating Expenses", type: "expense", normalSide: "debit" }
];

function ensureAccountingData(data) {
  if (typeof ensureErpCollections === "function") {
    ensureErpCollections(data);
  } else {
    for (const k of ["purchases","purchaseOrders","purchaseReturns","salesOrders","salesReturns","sales","moves","parties","products","warehouses","auditLogs"]) {
      if (!Array.isArray(data[k])) data[k] = [];
    }
    if (!data.settings || typeof data.settings !== "object") data.settings = {};
  }
  if (!Array.isArray(data.accounts) || !data.accounts.length) {
    data.accounts = DEFAULT_ACCOUNTS.map((a) => ({ ...a, id: "acc-" + a.code, balance: 0 }));
  }
  if (!Array.isArray(data.journalEntries)) data.journalEntries = [];
}

function normalizeJournalLines(rawLines, accounts) {
  if (!Array.isArray(rawLines) || rawLines.length < 2) {
    const err = new Error("Journal entry requires at least 2 lines");
    err.statusCode = 400;
    throw err;
  }
  let sumDebit = 0;
  let sumCredit = 0;
  const lines = rawLines.map((l) => {
    const acc = accounts.find((a) => a.code === String(l.accountCode || l.code || "") || a.id === l.accountId);
    if (!acc) {
      const err = new Error("Account not found: " + (l.accountCode || l.code || l.accountId || "unknown"));
      err.statusCode = 404;
      throw err;
    }
    const debit = round2(Math.max(0, num(l.debit, 0)));
    const credit = round2(Math.max(0, num(l.credit, 0)));
    if ((debit > 0 && credit > 0) || (debit === 0 && credit === 0)) {
      const err = new Error("Each line must have either debit or credit");
      err.statusCode = 400;
      throw err;
    }
    sumDebit = round2(sumDebit + debit);
    sumCredit = round2(sumCredit + credit);
    return {
      accountId: acc.id,
      accountCode: acc.code,
      accountName: acc.name,
      debit,
      credit,
      memo: l.memo || ""
    };
  });

  if (Math.abs(sumDebit - sumCredit) > 0.009) {
    const err = new Error(`Unbalanced journal entry: debit=${sumDebit}, credit=${sumCredit}`);
    err.statusCode = 400;
    throw err;
  }
  return { lines, totalDebit: sumDebit, totalCredit: sumCredit };
}

function postJournalEntry(data, { date, refType, refId, description, lines, actor = "system" }) {
  ensureAccountingData(data);
  const { lines: normLines, totalDebit, totalCredit } = normalizeJournalLines(lines, data.accounts);
  for (const ln of normLines) {
    const acc = data.accounts.find((a) => a.code === ln.accountCode);
    if (!acc) continue;
    const delta = acc.normalSide === "debit" ? ln.debit - ln.credit : ln.credit - ln.debit;
    acc.balance = round2(num(acc.balance, 0) + delta);
  }
  const entry = {
    id: crypto.randomUUID(),
    no: data.journalEntries.length + 1,
    date: date || new Date().toISOString(),
    refType: refType || "manual",
    refId: refId || null,
    description: description || "",
    lines: normLines,
    totalDebit,
    totalCredit,
    postedBy: actor,
    createdAt: new Date().toISOString()
  };
  data.journalEntries.push(entry);
  logAudit(data, actor, "journal.post", "journal_entry", entry.id, { no: entry.no, total: totalDebit, refType });
  return entry;
}

function getTrialBalance(data) {
  ensureAccountingData(data);
  let totalDebit = 0;
  let totalCredit = 0;
  const rows = data.accounts.map((a) => {
    const bal = round2(num(a.balance, 0));
    const debit = a.normalSide === "debit" ? Math.max(0, bal) : Math.max(0, -bal);
    const credit = a.normalSide === "credit" ? Math.max(0, bal) : Math.max(0, -bal);
    totalDebit = round2(totalDebit + debit);
    totalCredit = round2(totalCredit + credit);
    return { code: a.code, name: a.name, type: a.type, debit, credit, balance: bal };
  });
  return { rows, totalDebit, totalCredit, balanced: Math.abs(totalDebit - totalCredit) <= 0.009 };
}

function getIncomeStatement(data) {
  ensureAccountingData(data);
  const revenues = data.accounts
    .filter((a) => a.type === "revenue")
    .map((a) => ({ code: a.code, name: a.name, amount: round2(num(a.balance, 0)) }));
  const expenses = data.accounts
    .filter((a) => a.type === "expense")
    .map((a) => ({ code: a.code, name: a.name, amount: round2(num(a.balance, 0)) }));
  const totalRevenue = round2(revenues.reduce((s, r) => s + r.amount, 0));
  const totalExpense = round2(expenses.reduce((s, e) => s + e.amount, 0));
  const netIncome = round2(totalRevenue - totalExpense);
  return { revenues, expenses, totalRevenue, totalExpense, netIncome };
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

function mountAccountingRoutes(_app, ctx) {
  const load = typeof ctx.loadData === "function" ? ctx.loadData : () => ctx.data;
  const save = typeof ctx.saveData === "function" ? ctx.saveData : () => {};

  return async function handleAccounting(req, res) {
    const urlPath = (req.url || "").split("?")[0];
    if (!urlPath.startsWith("/api/erp/")) return false;
    const data = load();
    ensureAccountingData(data);
    const actor = (req.user && (req.user.username || req.user.id)) || req.headers["x-actor"] || "owner";

    try {
      if (req.method === "GET" && urlPath === "/api/erp/accounts") {
        sendJson(res, 200, { ok: true, items: data.accounts });
        return true;
      }
      if (req.method === "POST" && urlPath === "/api/erp/accounts") {
        const b = await readBody(req);
        if (!b.code || !b.name || !b.type) {
          sendJson(res, 400, { ok: false, error: "code, name, and type are required" });
          return true;
        }
        if (data.accounts.some((a) => a.code === String(b.code))) {
          sendJson(res, 409, { ok: false, error: "Account code already exists" });
          return true;
        }
        const normalSide = b.normalSide || (["asset", "expense"].includes(b.type) ? "debit" : "credit");
        const acc = {
          id: "acc-" + String(b.code),
          code: String(b.code),
          name: String(b.name),
          type: String(b.type),
          normalSide,
          balance: round2(num(b.balance, 0))
        };
        data.accounts.push(acc);
        logAudit(data, actor, "account.create", "account", acc.id, { code: acc.code, name: acc.name });
        save(data);
        sendJson(res, 201, { ok: true, account: acc });
        return true;
      }
      if (req.method === "GET" && urlPath === "/api/erp/journal") {
        sendJson(res, 200, { ok: true, items: data.journalEntries });
        return true;
      }
      if (req.method === "POST" && urlPath === "/api/erp/journal") {
        const b = await readBody(req);
        const entry = postJournalEntry(data, {
          date: b.date,
          refType: b.refType || "manual",
          refId: b.refId || null,
          description: b.description || b.note || "Manual journal entry",
          lines: b.lines,
          actor
        });
        save(data);
        sendJson(res, 201, { ok: true, entry });
        return true;
      }
      if (req.method === "GET" && urlPath === "/api/erp/trial-balance") {
        sendJson(res, 200, { ok: true, report: getTrialBalance(data) });
        return true;
      }
      if (req.method === "GET" && urlPath === "/api/erp/income-statement") {
        sendJson(res, 200, { ok: true, report: getIncomeStatement(data) });
        return true;
      }
      return false;
    } catch (err) {
      sendJson(res, err.statusCode || 400, { ok: false, error: err.message || "Bad request" });
      return true;
    }
  };
}

export { mountAccountingRoutes, ensureAccountingData, postJournalEntry, getTrialBalance, getIncomeStatement };

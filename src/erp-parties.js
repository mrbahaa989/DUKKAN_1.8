import crypto from "crypto";
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const round2 = (n) => Number(num(n, 0).toFixed(2));

function ensurePartiesData(data) {
  for (const k of ["parties", "partyPayments", "purchases", "purchaseReturns", "sales", "salesReturns", "journalEntries", "auditLogs"]) {
    if (!Array.isArray(data[k])) data[k] = [];
  }
}

function logPartyAudit(data, actor, action, entity, entityId, after) {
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

function createParty(data, payload, actor = "parties") {
  ensurePartiesData(data);
  if (!payload || !payload.name) {
    const err = new Error("Party name is required");
    err.statusCode = 400;
    throw err;
  }
  const type = ["customer", "supplier", "both"].includes(payload.type) ? payload.type : "customer";
  const openingBalance = round2(num(payload.openingBalance ?? payload.balance, 0));
  const creditLimit = round2(Math.max(0, num(payload.creditLimit, 0)));
  const party = {
    id: payload.id || ("pty-" + crypto.randomBytes(3).toString("hex")),
    name: String(payload.name),
    type,
    phone: payload.phone ? String(payload.phone) : "",
    email: payload.email ? String(payload.email) : "",
    creditLimit,
    balance: openingBalance,
    active: payload.active !== false,
    createdAt: new Date().toISOString()
  };
  data.parties.push(party);
  logPartyAudit(data, actor, "party.create", "party", party.id, { name: party.name, type: party.type, balance: party.balance });
  return party;
}

function recordPartyPayment(data, { partyId, amount, direction = "in", method = "cash", note = "", actor = "parties" }) {
  ensurePartiesData(data);
  const amt = round2(num(amount, 0));
  if (!partyId || amt <= 0) {
    const err = new Error("partyId and positive amount are required");
    err.statusCode = 400;
    throw err;
  }
  const party = data.parties.find((p) => p.id === partyId);
  if (!party) {
    const err = new Error("Party not found");
    err.statusCode = 404;
    throw err;
  }
  const dir = direction === "out" ? "out" : "in";
  const delta = dir === "in" ? -amt : amt;
  party.balance = round2(num(party.balance, 0) + delta);

  const payment = {
    id: crypto.randomUUID(),
    no: data.partyPayments.length + 1,
    partyId: party.id,
    partyName: party.name,
    direction: dir,
    amount: amt,
    method: String(method || "cash"),
    note: String(note || ""),
    balanceAfter: party.balance,
    createdAt: new Date().toISOString(),
    createdBy: actor
  };
  data.partyPayments.push(payment);

  if (Array.isArray(data.accounts) && data.accounts.length) {
    const cashAcc = data.accounts.find((a) => a.code === "1010");
    const arAcc = data.accounts.find((a) => a.code === "1120");
    const apAcc = data.accounts.find((a) => a.code === "2010");
    if (cashAcc && (arAcc || apAcc)) {
      const lines = dir === "in" && arAcc
        ? [
            { accountId: cashAcc.id, accountCode: cashAcc.code, accountName: cashAcc.name, debit: amt, credit: 0, memo: note || "Receipt from party" },
            { accountId: arAcc.id, accountCode: arAcc.code, accountName: arAcc.name, debit: 0, credit: amt, memo: note || "AR settlement" }
          ]
        : apAcc
        ? [
            { accountId: apAcc.id, accountCode: apAcc.code, accountName: apAcc.name, debit: amt, credit: 0, memo: note || "AP settlement" },
            { accountId: cashAcc.id, accountCode: cashAcc.code, accountName: cashAcc.name, debit: 0, credit: amt, memo: note || "Payment to party" }
          ]
        : null;
      if (lines) {
        for (const ln of lines) {
          const acc = data.accounts.find((a) => a.code === ln.accountCode);
          if (acc) {
            const d = acc.normalSide === "debit" ? ln.debit - ln.credit : ln.credit - ln.debit;
            acc.balance = round2(num(acc.balance, 0) + d);
          }
        }
        data.journalEntries.push({
          id: crypto.randomUUID(),
          no: data.journalEntries.length + 1,
          date: payment.createdAt,
          refType: "party_payment",
          refId: payment.id,
          description: note || `Party payment (${dir}) - ${party.name}`,
          lines,
          totalDebit: amt,
          totalCredit: amt,
          postedBy: actor,
          createdAt: payment.createdAt
        });
      }
    }
  }

  logPartyAudit(data, actor, "party.payment", "party_payment", payment.id, {
    partyId: party.id,
    direction: dir,
    amount: amt,
    balanceAfter: party.balance
  });
  return payment;
}

function getPartyStatement(data, partyId) {
  ensurePartiesData(data);
  const party = data.parties.find((p) => p.id === partyId);
  if (!party) {
    const err = new Error("Party not found");
    err.statusCode = 404;
    throw err;
  }
  const entries = [];
  for (const s of data.sales) {
    if (s.customerId === party.id || s.partyId === party.id) {
      entries.push({ date: s.createdAt || s.date || "", kind: "sale", refId: s.id, amount: round2(num(s.total ?? s.grandTotal, 0)) });
    }
  }
  for (const p of data.purchases) {
    if (p.supplierId === party.id || p.partyId === party.id) {
      entries.push({ date: p.createdAt || p.date || "", kind: "purchase", refId: p.id, amount: round2(num(p.total ?? p.grandTotal, 0)) });
    }
  }
  for (const pay of data.partyPayments) {
    if (pay.partyId === party.id) {
      entries.push({ date: pay.createdAt, kind: "payment_" + pay.direction, refId: pay.id, amount: round2(num(pay.amount, 0)) });
    }
  }
  entries.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const creditLimit = round2(num(party.creditLimit, 0));
  const currentBalance = round2(num(party.balance, 0));
  return {
    party,
    currentBalance,
    creditLimit,
    availableCredit: creditLimit > 0 ? round2(creditLimit - currentBalance) : null,
    entries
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

function mountPartiesRoutes(_app, ctx) {
  const load = typeof ctx.loadData === "function" ? ctx.loadData : () => ctx.data;
  const save = typeof ctx.saveData === "function" ? ctx.saveData : () => {};

  return async function handleParties(req, res) {
    const urlPath = (req.url || "").split("?")[0];
    if (!urlPath.startsWith("/api/erp/")) return false;
    const data = load();
    ensurePartiesData(data);
    const actor = (req.user && (req.user.username || req.user.id)) || req.headers["x-actor"] || "parties";

    try {
      if (req.method === "GET" && urlPath === "/api/erp/parties") {
        sendJson(res, 200, { ok: true, items: data.parties });
        return true;
      }
      if (req.method === "POST" && urlPath === "/api/erp/parties") {
        const b = await readBody(req);
        const party = createParty(data, b, actor);
        save(data);
        sendJson(res, 201, { ok: true, party });
        return true;
      }
      if (req.method === "POST" && urlPath === "/api/erp/party-payments") {
        const b = await readBody(req);
        const payment = recordPartyPayment(data, { ...b, actor });
        save(data);
        sendJson(res, 201, { ok: true, payment });
        return true;
      }
      const stMatch = urlPath.match(/^\/api\/erp\/parties\/([^/]+)\/statement$/);
      if (req.method === "GET" && stMatch) {
        const statement = getPartyStatement(data, decodeURIComponent(stMatch[1]));
        sendJson(res, 200, { ok: true, statement });
        return true;
      }
      return false;
    } catch (err) {
      sendJson(res, err.statusCode || 400, { ok: false, error: err.message || "Bad request" });
      return true;
    }
  };
}

export { mountPartiesRoutes, ensurePartiesData, createParty, recordPartyPayment, getPartyStatement };

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const round2 = (n) => Number(num(n, 0).toFixed(2));

function ensureExecutiveData(data) {
  for (const k of [
    "sales", "purchases", "purchaseReturns", "salesReturns",
    "warehouses", "products", "parties", "partyPayments",
    "accounts", "journalEntries", "moves", "auditLogs"
  ]) {
    if (!Array.isArray(data[k])) data[k] = [];
  }
}

function getExecutiveSummary(data) {
  ensureExecutiveData(data);

  const salesTotal = round2(data.sales.reduce((s, x) => s + num(x.total ?? x.grandTotal, 0), 0));
  const purchasesTotal = round2(data.purchases.reduce((s, x) => s + num(x.total ?? x.grandTotal, 0), 0));
  const salesReturnsTotal = round2(data.salesReturns.reduce((s, x) => s + num(x.total ?? x.grandTotal, 0), 0));
  const purchasesReturnsTotal = round2(data.purchaseReturns.reduce((s, x) => s + num(x.total ?? x.grandTotal, 0), 0));

  const totalStockUnits = round2(data.products.reduce((s, p) => s + num(p.stock, 0), 0));
  const lowStockItems = data.products.filter((p) => {
    const min = num(p.minStock ?? p.reorderLevel ?? 0, 0);
    return min > 0 && num(p.stock, 0) <= min;
  }).length;

  const receivablesTotal = round2(
    data.parties
      .filter((p) => p.type === "customer" || p.type === "both")
      .reduce((s, p) => s + Math.max(0, num(p.balance, 0)), 0)
  );
  const payablesTotal = round2(
    data.parties
      .filter((p) => p.type === "supplier" || p.type === "both")
      .reduce((s, p) => s + Math.max(0, num(p.balance, 0)), 0)
  );

  let revenues = round2(
    data.accounts.filter((a) => a.type === "revenue").reduce((s, a) => s + num(a.balance, 0), 0)
  );
  let expenses = round2(
    data.accounts.filter((a) => a.type === "expense").reduce((s, a) => s + num(a.balance, 0), 0)
  );
  if ((revenues === 0 && expenses === 0) && Array.isArray(data.journalEntries) && data.journalEntries.length > 0) {
    let jeRev = 0, jeExp = 0;
    for (const je of data.journalEntries) {
      for (const ln of (je.lines || [])) {
        const acc = data.accounts.find((a) => a.code === ln.accountCode);
        if (!acc) continue;
        const d = num(ln.debit, 0), c = num(ln.credit, 0);
        if (acc.type === "revenue") jeRev += (acc.normalSide === "debit" ? d - c : c - d);
        if (acc.type === "expense") jeExp += (acc.normalSide === "credit" ? c - d : d - c);
      }
    }
    if (jeRev > 0) revenues = round2(jeRev);
    if (jeExp > 0) expenses = round2(jeExp);
  }
  const netIncome = round2(revenues - expenses);

  return {
    commercial: {
      salesCount: data.sales.length,
      salesTotal,
      salesReturnsTotal,
      purchasesCount: data.purchases.length,
      purchasesTotal,
      purchasesReturnsTotal
    },
    inventory: {
      warehousesCount: data.warehouses.length,
      productsCount: data.products.length,
      totalStockUnits,
      lowStockItems,
      movesCount: data.moves.length
    },
    parties: {
      partiesCount: data.parties.length,
      receivablesTotal,
      payablesTotal,
      paymentsCount: data.partyPayments.length
    },
    accounting: {
      accountsCount: data.accounts.length,
      journalEntriesCount: data.journalEntries.length,
      revenues,
      expenses,
      netIncome
    },
    auditLogsCount: data.auditLogs.length
  };
}

function getSystemHealth(data) {
  ensureExecutiveData(data);
  let tbDebit = 0;
  let tbCredit = 0;
  for (const a of data.accounts) {
    const bal = round2(num(a.balance, 0));
    if (a.normalSide === "debit") tbDebit = round2(tbDebit + Math.max(0, bal));
    else tbCredit = round2(tbCredit + Math.max(0, bal));
  }
  const ledgerBalanced = Math.abs(tbDebit - tbCredit) <= 0.009;
  return {
    ok: true,
    status: ledgerBalanced ? "healthy" : "ledger_out_of_balance",
    ledgerBalanced,
    tbDebit,
    tbCredit,
    timestamp: new Date().toISOString()
  };
}

function sendJson(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function mountExecutiveRoutes(_app, ctx) {
  const load = typeof ctx.loadData === "function" ? ctx.loadData : () => ctx.data;

  return async function handleExecutive(req, res) {
    const rawUrl = req.url || "";
    const [urlPath, qs] = rawUrl.split("?");
    if (!urlPath.startsWith("/api/erp/")) return false;
    const data = load();
    ensureExecutiveData(data);

    if (req.method === "GET" && urlPath === "/api/erp/executive-summary") {
      const allSales = Array.isArray(data.sales) ? data.sales : [];
      const paidSales = allSales.filter(s => !s.refunded && s.status !== "refunded");
      const refundedSales = allSales.filter(s => s.refunded || s.status === "refunded");
      const realSalesTotal = paidSales.reduce((a, b) => a + Number(b.total ?? b.grandTotal ?? 0), 0);
      const realRefundsTotal = refundedSales.reduce((a, b) => a + Number(b.total ?? b.grandTotal ?? 0), 0);
      sendJson(res, 200, {
        ok: true,
        summary: getExecutiveSummary(data),
        realCommercial: {
          salesCount: allSales.length,
          salesTotal: realSalesTotal,
          salesReturnsCount: refundedSales.length,
          salesReturnsTotal: realRefundsTotal
        },
        recentSales: allSales.slice(-6).reverse(),
        recentRefunds: refundedSales.slice(-6).reverse()
      });
      return true;
    }
    if (req.method === "GET" && urlPath === "/api/erp/health") {
      sendJson(res, 200, getSystemHealth(data));
      return true;
    }
    if (req.method === "GET" && urlPath === "/api/erp/audit-logs") {
      const params = new URLSearchParams(qs || "");
      const entity = params.get("entity");
      const limit = Math.min(200, Math.max(1, Number(params.get("limit") || 50)));
      const rows = entity
        ? data.auditLogs.filter((x) => x.entity === entity)
        : data.auditLogs;
      sendJson(res, 200, { ok: true, total: rows.length, items: rows.slice(0, limit) });
      return true;
    }
    return false;
  };
}

export { mountExecutiveRoutes, ensureExecutiveData, getExecutiveSummary, getSystemHealth };

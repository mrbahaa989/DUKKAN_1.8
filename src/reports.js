const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const r3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

export function getProfitSummary(data) {
  let grossSales = 0;
  let creditSales = 0;
  let refundedSales = 0;
  let cogs = 0;

  for (const s of data.sales || []) {
    const total = Number(s.total) || 0;
    const saleCogs = (s.items || []).reduce(
      (sum, it) => sum + (Number(it.qty) || 0) * (Number(it.cost) || 0),
      0
    );
    if (s.refunded) {
      refundedSales += total;
    } else {
      grossSales += total;
      cogs += saleCogs;
      if (s.method === 'credit') creditSales += total;
    }
  }

  const netSales = r2(grossSales);
  const netCogs = r2(cogs);
  const grossProfit = r2(netSales - netCogs);
  const profitMarginPct = netSales > 0 ? r2((grossProfit / netSales) * 100) : 0;

  const inventoryValue = r2(
    (data.products || []).reduce(
      (sum, p) => sum + (Number(p.stock) || 0) * (Number(p.cost) || 0),
      0
    )
  );

  let receivables = 0;
  let payables = 0;
  for (const pt of data.parties || []) {
    const bal = Number(pt.balance) || 0;
    if (pt.type === 'supplier') {
      if (bal > 0) payables += bal;
    } else {
      if (bal > 0) receivables += bal;
    }
  }

  return {
    grossSales: r2(grossSales),
    creditSales: r2(creditSales),
    refundedSales: r2(refundedSales),
    netSales,
    cogs: netCogs,
    grossProfit,
    profitMarginPct,
    inventoryValue,
    receivables: r2(receivables),
    payables: r2(payables),
    openShiftsCount: (data.shifts || []).filter((sh) => sh.status === 'open').length,
    warehousesCount: (data.warehouses || []).length,
    auditLogsCount: (data.auditLogs || []).length,
  };
}

export function getProductPerformance(data) {
  const map = new Map();

  for (const p of data.products || []) {
    map.set(p.id, {
      productId: p.id,
      name: p.name,
      sku: p.sku || '',
      barcode: p.barcode || '',
      category: p.category || '',
      stock: r3(p.stock || 0),
      cost: r2(p.cost || 0),
      price: r2(p.price || 0),
      stockValue: r2((Number(p.stock) || 0) * (Number(p.cost) || 0)),
      soldQty: 0,
      revenue: 0,
      cogs: 0,
      profit: 0,
    });
  }

  for (const s of data.sales || []) {
    if (s.refunded) continue;
    for (const it of s.items || []) {
      const row = map.get(it.productId);
      if (!row) continue;
      const qty = Number(it.qty) || 0;
      const rev = qty * (Number(it.price) || 0);
      const itemCogs = qty * (Number(it.cost) || 0);
      row.soldQty = r3(row.soldQty + qty);
      row.revenue = r2(row.revenue + rev);
      row.cogs = r2(row.cogs + itemCogs);
      row.profit = r2(row.revenue - row.cogs);
    }
  }

  return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
}

export function productPerformanceToCsv(rows) {
  const headers = [
    'productId',
    'name',
    'sku',
    'barcode',
    'category',
    'stock',
    'cost',
    'price',
    'stockValue',
    'soldQty',
    'revenue',
    'cogs',
    'profit',
  ];
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [headers.join(',')];
  for (const r of rows) {
    lines.push(headers.map((h) => esc(r[h])).join(','));
  }
  return '\uFEFF' + lines.join('\n');
}

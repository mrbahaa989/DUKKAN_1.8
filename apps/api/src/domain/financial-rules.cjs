'use strict';

function round2(value) {
  if (!Number.isFinite(value)) throw new TypeError('المبلغ غير صالح');
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function calculateDocument(subtotalValue, discountValue = 0, taxRateValue = 0, taxAmountValue, totalValue) {
  const subtotal = round2(Number(subtotalValue));
  const discount = round2(Number(discountValue));
  const taxRate = Number(taxRateValue);
  if (subtotal < 0 || discount < 0 || discount > subtotal) throw new RangeError('الخصم يجب ألا يتجاوز قيمة الأصناف');
  if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) throw new RangeError('نسبة الضريبة خارج النطاق');
  const taxable = round2(subtotal - discount);
  const calculatedTax = round2(taxable * taxRate / 100);
  const tax = taxAmountValue === undefined ? calculatedTax : round2(Number(taxAmountValue));
  if (Math.abs(tax - calculatedTax) > 0.02) throw new RangeError('قيمة الضريبة لا تطابق النسبة');
  const total = round2(taxable + tax);
  if (totalValue !== undefined && Math.abs(total - round2(Number(totalValue))) > 0.02) throw new RangeError('الإجمالي لا يطابق الأصناف والخصم والضريبة');
  return { subtotal, discount, taxRate, tax, total, taxable };
}

function isBalanced(lines, tolerance = 0.01) {
  const debit = round2(lines.reduce((sum, line) => sum + Number(line.debit || 0), 0));
  const credit = round2(lines.reduce((sum, line) => sum + Number(line.credit || 0), 0));
  return debit > 0 && Math.abs(debit - credit) <= tolerance;
}


function allocateSaleLines(lines, document) {
  const rawGrossTotal = lines.reduce((sum, line) => sum + Number(line.quantity) * Number(line.unitPrice), 0);
  let grossAssigned = 0, discountAssigned = 0, netAssigned = 0, taxAssigned = 0;
  return lines.map((line, index) => {
    const isLast = index === lines.length - 1;
    const rawGross = Number(line.quantity) * Number(line.unitPrice);
    const grossAmount = isLast ? round2(document.subtotal - grossAssigned) : round2(rawGross);
    const lineDiscount = isLast
      ? round2(document.discount - discountAssigned)
      : Math.min(round2(document.discount * (rawGrossTotal > 0 ? rawGross / rawGrossTotal : 0)), round2(document.discount - discountAssigned));
    const netAmount = isLast
      ? round2(document.taxable - netAssigned)
      : round2(grossAmount - lineDiscount);
    const taxAmount = isLast
      ? round2(document.tax - taxAssigned)
      : (document.taxable > 0 ? Math.min(round2(document.tax * netAmount / document.taxable), round2(document.tax - taxAssigned)) : 0);
    const costAmount = round2(Number(line.quantity) * Number(line.unitCost));
    grossAssigned = round2(grossAssigned + grossAmount);
    discountAssigned = round2(discountAssigned + lineDiscount);
    netAssigned = round2(netAssigned + netAmount);
    taxAssigned = round2(taxAssigned + taxAmount);
    return { ...line, grossAmount, discountAmount: lineDiscount, netAmount, taxAmount, costAmount };
  });
}

function calculateReturnLine({ quantity, unitPrice, unitCost, discountRatio, taxRatio }) {
  const gross = Number(quantity) * Number(unitPrice);
  const net = round2(gross * (1 - Number(discountRatio)));
  const tax = round2(net * Number(taxRatio));
  const cost = round2(Number(quantity) * Number(unitCost));
  return { net, tax, cost, total: round2(net + tax) };
}


function calculatePurchaseReturnJournal({ netAmount, taxAmount, carryingValue, refundMethod = 'credit' }) {
  const net = round2(Number(netAmount));
  const tax = round2(Number(taxAmount));
  const carrying = round2(Number(carryingValue));
  if (net < 0 || tax < 0 || carrying < 0) throw new RangeError('قيمة مرتجع المشتريات غير صالحة');
  if (!['cash', 'credit'].includes(refundMethod)) throw new RangeError('طريقة تسوية مرتجع المورد غير صالحة');
  const total = round2(net + tax);
  const difference = round2(net - carrying);
  const lines = [
    ...(total > 0 ? [{ code: refundMethod === 'cash' ? '1000' : '2000', debit: total, credit: 0 }] : []),
    ...(carrying > 0 ? [{ code: '1200', debit: 0, credit: carrying }] : []),
    ...(tax > 0 ? [{ code: '1300', debit: 0, credit: tax }] : []),
    ...(difference > 0 ? [{ code: '4400', debit: 0, credit: difference }] : []),
    ...(difference < 0 ? [{ code: '5300', debit: Math.abs(difference), credit: 0 }] : []),
  ];
  if (lines.length && !isBalanced(lines)) throw new RangeError('قيد مرتجع المشتريات غير متوازن');
  return { total, difference, lines };
}

function discountedUnitCost(unitCost, discountRatio) {
  return Math.round((Number(unitCost) * (1 - Number(discountRatio)) + Number.EPSILON) * 10000) / 10000;
}

module.exports = { round2, calculateDocument, isBalanced, calculateReturnLine, discountedUnitCost, allocateSaleLines, calculatePurchaseReturnJournal };

import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { calculateDocument, isBalanced, calculateReturnLine, discountedUnitCost, allocateSaleLines, calculatePurchaseReturnJournal } = require('../src/domain/financial-rules.cjs');

test('invoice discount is applied before tax', () => {
  const doc = calculateDocument(100, 10, 14, 12.6, 102.6);
  assert.deepEqual(doc, { subtotal: 100, discount: 10, taxRate: 14, tax: 12.6, total: 102.6, taxable: 90 });
});

test('invoice rejects discount above subtotal and mismatched tax', () => {
  assert.throws(() => calculateDocument(100, 101, 14, undefined, 0), /الخصم/);
  assert.throws(() => calculateDocument(100, 0, 14, 10, 110), /الضريبة/);
});

test('sale journal balances cash, receivable, discount, tax and cost of goods', () => {
  const lines = [
    { code: '1000', debit: 40, credit: 0 },
    { code: '1100', debit: 62.6, credit: 0 },
    { code: '4100', debit: 10, credit: 0 },
    { code: '4000', debit: 0, credit: 100 },
    { code: '2100', debit: 0, credit: 12.6 },
    { code: '5000', debit: 30, credit: 0 },
    { code: '1200', debit: 0, credit: 30 },
  ];
  assert.equal(isBalanced(lines), true);
  assert.equal(isBalanced(lines.slice(0, 6)), false);
});

test('purchase discounts reduce inventory cost and purchase journal remains balanced', () => {
  const doc = calculateDocument(100, 10, 14, 12.6, 102.6);
  const lines = [
    { code: '1200', debit: doc.taxable, credit: 0 },
    { code: '1300', debit: doc.tax, credit: 0 },
    { code: '1000', debit: 0, credit: 40 },
    { code: '2000', debit: 0, credit: 62.6 },
  ];
  assert.equal(isBalanced(lines), true);
  assert.equal(discountedUnitCost(12.5, 0.1), 11.25);
});

test('return values reverse original discount and tax proportionally', () => {
  const line = calculateReturnLine({ quantity: 2, unitPrice: 50, unitCost: 20, discountRatio: 0.1, taxRatio: 0.14 });
  assert.deepEqual(line, { net: 90, tax: 12.6, cost: 40, total: 102.6 });
});


test('sale line allocation adds back exactly to invoice subtotal, discount and tax', () => {
  const doc = calculateDocument(100.01, 7.77, 14, 12.91, 105.15);
  const lines = allocateSaleLines([
    { quantity: 1, unitPrice: 33.33, unitCost: 10 },
    { quantity: 2, unitPrice: 22.22, unitCost: 11 },
  ], doc);
  assert.equal(Math.round(lines.reduce((sum, line) => sum + line.netAmount, 0) * 100) / 100, doc.taxable);
  assert.equal(Math.round(lines.reduce((sum, line) => sum + line.taxAmount, 0) * 100) / 100, doc.tax);
  assert.equal(lines.reduce((sum, line) => sum + line.costAmount, 0), 32);
});


test('purchase return journal balances when the supplier refund exceeds carrying value', () => {
  const result = calculatePurchaseReturnJournal({ netAmount: 90, taxAmount: 12.6, carryingValue: 80, refundMethod: 'credit' });
  assert.equal(result.total, 102.6);
  assert.equal(result.difference, 10);
  assert.deepEqual(result.lines, [
    { code: '2000', debit: 102.6, credit: 0 },
    { code: '1200', debit: 0, credit: 80 },
    { code: '1300', debit: 0, credit: 12.6 },
    { code: '4400', debit: 0, credit: 10 },
  ]);
  assert.equal(isBalanced(result.lines), true);
});

test('purchase return journal records a carrying-value loss when stock value is higher', () => {
  const result = calculatePurchaseReturnJournal({ netAmount: 90, taxAmount: 12.6, carryingValue: 100, refundMethod: 'cash' });
  assert.equal(result.difference, -10);
  assert.deepEqual(result.lines, [
    { code: '1000', debit: 102.6, credit: 0 },
    { code: '1200', debit: 0, credit: 100 },
    { code: '1300', debit: 0, credit: 12.6 },
    { code: '5300', debit: 10, credit: 0 },
  ]);
  assert.equal(isBalanced(result.lines), true);
});

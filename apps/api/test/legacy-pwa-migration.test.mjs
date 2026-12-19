import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeLegacyPwaBackup } from '../scripts/import-legacy-pwa.mjs';

test('legacy PWA backup normalization creates unique product codes', () => {
  const normalized = normalizeLegacyPwaBackup({
    meta: { secret: 'test-secret' },
    products: [
      { id: 'legacy-1', name: 'لبن', sku: '', price: 20, cost: 15, stock: 4, unit: 'علبة' },
      { id: 'legacy-2', name: 'شاي', sku: 'tea-1', barcode: '123', price: 10, cost: 7, stock: 2 },
      { id: 'legacy-3', name: 'شاي ثاني', sku: 'TEA-1', price: 11, cost: 8, stock: 1 },
    ],
    sales: [{ id: 'sale-1' }],
  });
  assert.equal(normalized.products.length, 3);
  assert.ok(normalized.products.every((product) => product.sku));
  assert.equal(new Set(normalized.products.map((product) => product.sku)).size, 3);
  assert.equal(normalized.salesCount, 1);
  assert.equal(normalized.products[0].unit, 'علبة');
});

test('legacy PWA backup rejects invalid backup and product numbers', () => {
  assert.throws(() => normalizeLegacyPwaBackup({ products: [] }), /valid Dukkan PWA backup/);
  assert.throws(() => normalizeLegacyPwaBackup({
    meta: { secret: 'test-secret' },
    products: [{ name: 'منتج', sku: 'P1', price: -1 }],
  }), /Invalid product numbers/);
});

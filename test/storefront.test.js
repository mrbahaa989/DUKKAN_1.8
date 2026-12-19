import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

test('public storefront exposes only active public product fields and WhatsApp config', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dukkan-store-'));
  const app = createApp({ dataDir });
  const port = await app.start(0);
  const base = `http://127.0.0.1:${port}`;
  try {
    const page = await fetch(`${base}/store`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /إرسال الطلب عبر واتساب/);
    let r = await fetch(`${base}/api/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ businessName: 'متجر الاختبار', password: '12345678', lang: 'ar' }) });
    assert.equal(r.status, 200);
    const cookie = r.headers.get('set-cookie').split(';')[0];
    const ownerFetch = (url, body) => fetch(`${base}${url}`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    r = await fetch(`${base}/api/settings`, { method: 'PUT', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ settings: { whatsappNumber: '201012345678', storefrontTitle: 'كتالوجنا', storefrontEnabled: true, brandLogo: 'data:image/png;base64,aGVsbG8=', brandColor: '#123456' } }) });
    assert.equal(r.status, 200);
    r = await ownerFetch('/api/products', { name: 'هاتف تجريبي', sku: 'M-1', category: 'هواتف', unit: 'قطعة', price: 5000, cost: 4000, stock: 4, description: 'وصف علني', imageUrl: 'https://example.com/p.jpg', public: true });
    assert.equal(r.status, 200);
    r = await ownerFetch('/api/products', { name: 'منتج مخفي', sku: 'H-1', category: 'هواتف', unit: 'قطعة', price: 10, cost: 5, stock: 1, public: false });
    assert.equal(r.status, 200);
    const catalog = await (await fetch(`${base}/api/public/catalog`)).json();
    assert.equal(catalog.businessName, 'متجر الاختبار');
    assert.equal(catalog.title, 'كتالوجنا');
    assert.equal(catalog.phone, '201012345678');
    assert.equal(catalog.brandLogo, 'data:image/png;base64,aGVsbG8=');
    assert.equal(catalog.brandColor, '#123456');
    assert.equal(catalog.products.length, 1);
    assert.equal(catalog.products[0].name, 'هاتف تجريبي');
    assert.equal(catalog.products[0].cost, undefined);
    r = await fetch(`${base}/api/settings`, { method: 'PUT', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ settings: { storefrontEnabled: false } }) });
    assert.equal(r.status, 200);
    assert.equal((await (await fetch(`${base}/api/public/catalog`)).json()).products.length, 0);
  } finally {
    await app.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

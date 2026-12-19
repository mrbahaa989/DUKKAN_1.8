import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

test('first-run setup saves business profile, single-shop size and sales modes', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dukkan-profile-'));
  const app = createApp({ dataDir, env: {} });
  const base = `http://127.0.0.1:${await app.start(0)}`;
  t.after(async () => { await app.stop(); fs.rmSync(dataDir, { recursive: true, force: true }); });
  const setup = await fetch(`${base}/api/setup`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ businessName: 'مطعم الاختبار', businessType: 'restaurant', businessSize: 'single_large', salesModes: ['dine_in','takeaway','delivery','bad-value'], password: 'secure-pass-123' }),
  });
  assert.equal(setup.status, 200);
  const cookie = setup.headers.get('set-cookie').split(';')[0];
  const basics = await (await fetch(`${base}/api/basics`, { headers: { cookie } })).json();
  assert.equal(basics.businessType, 'restaurant');
  assert.equal(basics.businessSize, 'single_large');
  assert.deepEqual(basics.salesModes, ['dine_in','takeaway','delivery']);
  assert.ok(basics.categories.includes('وجبات'));
  assert.ok(basics.units.includes('طبق'));
});

test('settings can update activity profile and reject unknown values', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dukkan-profile-settings-'));
  const app = createApp({ dataDir, env: {} });
  const base = `http://127.0.0.1:${await app.start(0)}`;
  t.after(async () => { await app.stop(); fs.rmSync(dataDir, { recursive: true, force: true }); });
  const setup = await fetch(`${base}/api/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ businessName: 'عطارة', password: 'secure-pass-123' }) });
  const cookie = setup.headers.get('set-cookie').split(';')[0];
  const save = await fetch(`${base}/api/settings`, { method: 'PUT', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ settings: { businessType: 'spice_shop', businessSize: 'single_medium', salesModes: ['weight','piece','invalid'] } }) });
  assert.equal(save.status, 200);
  const settings = (await save.json()).settings;
  assert.equal(settings.businessType, 'spice_shop');
  assert.equal(settings.businessSize, 'single_medium');
  assert.deepEqual(settings.salesModes, ['weight','piece']);
  const basics = await (await fetch(`${base}/api/basics`, { headers: { cookie } })).json();
  assert.equal(basics.businessType, 'spice_shop');
});

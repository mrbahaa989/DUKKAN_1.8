import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

test('ERP API modules are routed after authentication and return module data', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dukkan-erp-routing-'));
  const app = createApp({ dataDir, env: {} });
  const base = `http://127.0.0.1:${await app.start(0)}`;
  t.after(async () => {
    await app.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  const call = async (url, { method = 'GET', body, cookie } = {}) => {
    const response = await fetch(base + url, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(cookie ? { cookie } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const raw = await response.text();
    let payload;
    try { payload = JSON.parse(raw); } catch { payload = raw; }
    return { status: response.status, payload, cookie: response.headers.get('set-cookie')?.split(';')[0] };
  };

  assert.equal((await call('/api/erp/health')).status, 401, 'ERP routes remain protected');
  const setup = await call('/api/setup', { method: 'POST', body: { businessName: 'اختبار', password: 'secure-pass-123' } });
  assert.equal(setup.status, 200);
  const owner = setup.cookie;

  const checks = [
    ['/api/erp/health', (p) => p.ok === true && p.status !== undefined],
    ['/api/erp/accounts', (p) => p.ok === true && Array.isArray(p.items) && p.items.length >= 9],
    ['/api/erp/warehouses', (p) => p.ok === true && Array.isArray(p.items)],
    ['/api/erp/parties', (p) => p.ok === true && Array.isArray(p.items)],
    ['/api/erp/overview', (p) => p.ok === true && typeof p === 'object' && !('settings' in p)],
    ['/api/erp/executive-summary', (p) => p.ok === true && Boolean(p.summary) && Boolean(p.realCommercial)],
  ];

  for (const [url, validate] of checks) {
    const result = await call(url, { cookie: owner });
    assert.equal(result.status, 200, `${url} should be handled by its ERP module`);
    assert.equal(validate(result.payload), true, `${url} should return its expected payload, got ${JSON.stringify(result.payload)}`);
    assert.equal('settings' in result.payload, false, `${url} must not fall through to legacy settings response`);
  }

  const staffSetup = await call('/api/settings', { method: 'PUT', cookie: owner, body: { settings: { staffPin: '2468' } } });
  assert.equal(staffSetup.status, 200);
  const staffLogin = await call('/api/login', { method: 'POST', body: { password: '2468' } });
  assert.equal(staffLogin.status, 200);
  assert.equal((await call('/api/erp/accounts', { cookie: staffLogin.cookie })).status, 403,
    'cashier sessions must not access enterprise accounting administration');

  const unknown = await call('/api/this-route-does-not-exist', { cookie: owner });
  assert.equal(unknown.status, 404, 'unknown API routes must not return settings as a successful response');
});

test('sync transport authenticates, validates, deduplicates and exposes a pull cursor', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dukkan-sync-api-'));
  const app = createApp({ dataDir, env: {} });
  const base = `http://127.0.0.1:${await app.start(0)}`;
  t.after(async () => { await app.stop(); fs.rmSync(dataDir, { recursive: true, force: true }); });
  const call = async (url, { method = 'GET', body, cookie } = {}) => {
    const response = await fetch(base + url, {
      method,
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, payload: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
  };
  assert.equal((await call('/api/sync/status')).status, 401);
  const setup = await call('/api/setup', { method: 'POST', body: { businessName: 'مزامنة', password: 'secure-pass-123' } });
  const owner = setup.cookie;
  const deviceId = 'device_00000001';
  const event = { id: '550e8400-e29b-41d4-a716-446655440000', deviceId, sequence: 1, entity: 'sale', operation: 'create', entityId: 'offline-sale-1', payload: { total: 90 } };
  const pushed = await call('/api/sync/push', { method: 'POST', cookie: owner, body: { deviceId, events: [event] } });
  assert.equal(pushed.status, 200);
  assert.equal(pushed.payload.accepted[0].status, 'pending_review');
  const retried = await call('/api/sync/push', { method: 'POST', cookie: owner, body: { deviceId, events: [event] } });
  assert.equal(retried.payload.accepted[0].duplicate, true);
  const pulled = await call('/api/sync/pull?after=0&limit=10', { cookie: owner });
  assert.equal(pulled.status, 200);
  assert.equal(pulled.payload.events.length, 1);
  assert.equal((await call('/api/sync/status', { cookie: owner })).payload.queued, 1);
});

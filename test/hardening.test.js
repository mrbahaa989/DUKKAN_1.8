import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createApp } from '../src/app.js';
import { isPrivateAddress, isSafePublicUrl, postJson } from '../src/net-safety.js';

const json = { 'content-type': 'application/json' };

async function withApp(fn, env = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dukkan-hard-'));
  const app = createApp({ dataDir, env: { TRUST_PROXY: 'false', ...env } });
  const base = `http://127.0.0.1:${await app.start(0)}`;
  try {
    const setup = await fetch(`${base}/api/setup`, { method: 'POST', headers: json, body: JSON.stringify({ businessName: 'محل', password: 'Strong-Test-Password-2026' }) });
    assert.equal(setup.status, 200);
    const cookie = setup.headers.get('set-cookie').split(';')[0];
    await fn({ app, base, cookie, authed: { ...json, cookie } });
  } finally {
    await app.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

test('pages carry a strict CSP without inline scripts; API answers are never cached', async () => {
  await withApp(async ({ base, authed }) => {
    for (const page of ['/', '/store', '/inbox']) {
      const res = await fetch(base + page);
      const csp = res.headers.get('content-security-policy') || '';
      assert.match(csp, /script-src 'self'(;|$)/, `${page} script-src`);
      assert.match(csp, /object-src 'none'/);
      assert.match(csp, /frame-ancestors 'self'/);
      const html = await res.text();
      assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), false, `${page} has an inline <script>`);
      assert.equal(/\son(click|change|input|submit|load|error)\s*=/i.test(html), false, `${page} has an inline handler`);
    }
    const api = await fetch(`${base}/api/session`, { headers: authed });
    assert.equal(api.headers.get('cache-control'), 'no-store');
    assert.match(api.headers.get('permissions-policy') || '', /camera=\(self\)/);
  });
});

test('HEAD works for the app shell and health check (monitors, curl -I)', async () => {
  await withApp(async ({ base }) => {
    for (const p of ['/', '/health', '/store']) {
      const res = await fetch(base + p, { method: 'HEAD' });
      assert.equal(res.status, 200, p);
      assert.equal((await res.text()).length, 0);
    }
    assert.match((await fetch(base + '/', { method: 'HEAD' })).headers.get('content-security-policy'), /script-src 'self'/);
  });
});

test('cross-origin mutations are refused, same-origin and header-less ones work', async () => {
  await withApp(async ({ base, authed }) => {
    const body = JSON.stringify({ name: 'شاي', price: 5, cost: 3, stock: 1 });
    const evil = await fetch(`${base}/api/products`, { method: 'POST', headers: { ...authed, origin: 'https://evil.example' }, body });
    assert.equal(evil.status, 403);
    const same = await fetch(`${base}/api/products`, { method: 'POST', headers: { ...authed, origin: base }, body });
    assert.ok(same.status === 200 || same.status === 201, `same-origin status ${same.status}`);
    const none = await fetch(`${base}/api/products`, { method: 'POST', headers: authed, body: JSON.stringify({ name: 'سكر', price: 5, cost: 3, stock: 1 }) });
    assert.ok(none.status === 200 || none.status === 201);
  });
});

test('"log out everywhere" invalidates every existing session but keeps the caller signed in', async () => {
  await withApp(async ({ base, authed }) => {
    const stale = authed.cookie;
    assert.equal((await (await fetch(`${base}/api/session`, { headers: { cookie: stale } })).json()).authed, true);
    const res = await fetch(`${base}/api/logout-all`, { method: 'POST', headers: authed, body: '{}' });
    assert.equal(res.status, 200);
    const fresh = res.headers.get('set-cookie').split(';')[0];
    assert.equal((await (await fetch(`${base}/api/session`, { headers: { cookie: stale } })).json()).authed, false);
    assert.equal((await (await fetch(`${base}/api/session`, { headers: { cookie: fresh } })).json()).authed, true);
  });
});

test('successful sign-ins do not use up the failed-attempt budget', async () => {
  await withApp(async ({ base }) => {
    for (let i = 0; i < 15; i++) {
      const ok = await fetch(`${base}/api/login`, { method: 'POST', headers: json, body: JSON.stringify({ password: 'Strong-Test-Password-2026' }) });
      assert.equal(ok.status, 200, `login ${i}`);
    }
    for (let i = 0; i < 10; i++) {
      const bad = await fetch(`${base}/api/login`, { method: 'POST', headers: json, body: JSON.stringify({ password: 'nope-nope-nope' }) });
      assert.equal(bad.status, 401);
    }
    const locked = await fetch(`${base}/api/login`, { method: 'POST', headers: json, body: JSON.stringify({ password: 'Strong-Test-Password-2026' }) });
    assert.equal(locked.status, 429);
  });
});

test('order hook accepts the key in a header and throttles wrong keys', async () => {
  await withApp(async ({ app, base }) => {
    const key = app.data.settings.hookKey;
    const ok = await fetch(`${base}/hooks/order`, { method: 'POST', headers: { ...json, 'x-hook-key': key }, body: JSON.stringify({ id: 'h1', items: [] }) });
    assert.equal(ok.status, 200);
    let last;
    for (let i = 0; i < 31; i++) last = await fetch(`${base}/hooks/order?key=wrong`, { method: 'POST', headers: json, body: '{}' });
    assert.equal(last.status, 429);
  });
});

test('private, loopback, link-local and metadata addresses are blocked for webhooks', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.5', '172.20.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '224.0.0.1']) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '1.1.1.1', '93.184.216.34', '2606:4700:4700::1111']) assert.equal(isPrivateAddress(ip), false, ip);
  for (const url of ['http://169.254.169.254/latest/meta-data', 'http://localhost/x', 'https://printer.local/x', 'http://metadata.google.internal/', 'http://[::1]:8080/', 'https://user:pw@example.com/', 'ftp://example.com/', 'http://10.0.0.5/']) {
    assert.equal(isSafePublicUrl(url), false, url);
  }
  assert.equal(isSafePublicUrl('https://hooks.example.com/dukkan'), true);
});

test('postJson refuses internal targets in production mode and posts normally when local is allowed', async () => {
  await assert.rejects(() => postJson('http://127.0.0.1:9/x', {}), /blocked/);
  await assert.rejects(() => postJson('http://169.254.169.254/x', {}), /blocked/);
  let received = null;
  const target = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { received = JSON.parse(b); res.writeHead(204); res.end(); }); });
  await new Promise((r) => target.listen(0, '127.0.0.1', r));
  try {
    const status = await postJson(`http://127.0.0.1:${target.address().port}/hook`, { hello: 'dukkan' }, { allowLocal: true });
    assert.equal(status, 204);
    assert.deepEqual(received, { hello: 'dukkan' });
  } finally {
    target.close();
  }
});

test('the webhook setting rejects internal URLs when production mode is on', async () => {
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    await withApp(async ({ base, authed }) => {
      const res = await fetch(`${base}/api/settings`, { method: 'PUT', headers: authed, body: JSON.stringify({ settings: { webhookUrl: 'http://169.254.169.254/latest' } }) });
      assert.equal(res.status, 200);
      const settings = (await (await fetch(`${base}/api/settings`, { headers: authed })).json()).settings;
      assert.equal(settings.webhookUrl, '');
    });
  } finally {
    if (before === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = before;
  }
});

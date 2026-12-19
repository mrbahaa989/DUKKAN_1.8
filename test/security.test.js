import test from 'node:test';
import assert from 'node:assert/strict';
import { clientIp } from '../src/http.js';

test('client IP ignores spoofable forwarded headers unless a trusted proxy is enabled', () => {
  const req = {
    headers: { 'x-forwarded-for': '203.0.113.99' },
    socket: { remoteAddress: '192.0.2.10' },
  };
  assert.equal(clientIp(req), '192.0.2.10');
  assert.equal(clientIp(req, true), '203.0.113.99');
});

test('trusted proxy parsing uses the first client address and falls back safely', () => {
  const req = {
    headers: { 'x-forwarded-for': '198.51.100.7, 10.0.0.2' },
    socket: { remoteAddress: '10.0.0.1' },
  };
  assert.equal(clientIp(req, true), '198.51.100.7');
  assert.equal(clientIp({ headers: {}, socket: { remoteAddress: '127.0.0.1' } }, true), '127.0.0.1');
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

test('login throttling cannot be bypassed by changing a client-supplied X-Forwarded-For header', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dukkan-rate-limit-'));
  const app = createApp({ dataDir, env: { TRUST_PROXY: 'false' } });
  const port = await app.start(0);
  const base = `http://127.0.0.1:${port}`;
  try {
    const setup = await fetch(`${base}/api/setup`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ businessName: 'اختبار أمني', password: 'Strong-Test-Password-2026' }),
    });
    assert.equal(setup.status, 200);
    for (let i = 0; i < 10; i++) {
      const response = await fetch(`${base}/api/login`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `198.51.100.${i + 1}` },
        body: JSON.stringify({ password: 'wrong-password' }),
      });
      assert.equal(response.status, 401);
    }
    const blocked = await fetch(`${base}/api/login`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.200' },
      body: JSON.stringify({ password: 'wrong-password' }),
    });
    assert.equal(blocked.status, 429);
  } finally {
    await app.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

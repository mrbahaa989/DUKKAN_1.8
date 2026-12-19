import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { verifyWhatsAppSignature, extractWhatsAppEvents, normalizeWhatsAppRecipient, buildWhatsAppTextPayload } from '../src/whatsapp.js';

const secret = 'test-meta-app-secret';
const signed = (raw) => `sha256=${crypto.createHmac('sha256', secret).update(raw).digest('hex')}`;

test('WhatsApp helpers validate Meta signatures and normalize incoming messages', () => {
  const raw = Buffer.from('{"object":"whatsapp_business_account"}');
  assert.equal(verifyWhatsAppSignature(raw, signed(raw), secret), true);
  assert.equal(verifyWhatsAppSignature(raw, 'sha256=' + '0'.repeat(64), secret), false);
  assert.equal(verifyWhatsAppSignature(raw, signed(raw), ''), false);
  assert.equal(normalizeWhatsAppRecipient('+20 100-123-4567'), '201001234567');
  assert.equal(normalizeWhatsAppRecipient('abc'), '');
  assert.deepEqual(buildWhatsAppTextPayload('201001234567', 'أهلاً').text, { preview_url: false, body: 'أهلاً' });
  const events = extractWhatsAppEvents({ entry: [{ changes: [{ value: { contacts: [{ wa_id: '201001234567', profile: { name: 'عميل' } }], messages: [{ id: 'wamid.1', from: '201001234567', type: 'text', text: { body: 'طلب جديد' }, timestamp: '1700000000' }] } }] }] });
  assert.equal(events[0].contactName, 'عميل');
  assert.equal(events[0].text, 'طلب جديد');
});

test('WhatsApp webhook verifies Meta handshake, signed events and deduplicates deliveries', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dukkan-wa-'));
  const app = createApp({ dataDir, env: { META_APP_SECRET: secret, WHATSAPP_VERIFY_TOKEN: 'verify-me' } });
  const port = await app.start(0); const base = `http://127.0.0.1:${port}`;
  try {
    let r = await fetch(`${base}/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=12345`);
    assert.equal(r.status, 200); assert.equal(await r.text(), '12345');
    r = await fetch(`${base}/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=12345`);
    assert.equal(r.status, 403);
    const payload = { object: 'whatsapp_business_account', entry: [{ changes: [{ value: { contacts: [{ wa_id: '201001234567', profile: { name: 'عميل تجريبي' } }], messages: [{ id: 'wamid.test.1', from: '201001234567', type: 'text', text: { body: 'عايز أطلب' }, timestamp: '1700000000' }] } }] }] };
    const raw = JSON.stringify(payload);
    r = await fetch(`${base}/webhooks/whatsapp`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': signed(Buffer.from(raw)) }, body: raw });
    assert.equal(r.status, 200);
    await new Promise((resolve) => setTimeout(resolve, 250));
    r = await fetch(`${base}/api/setup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ businessName: 'اختبار', password: '12345678' }) });
    assert.equal(r.status, 200); const cookie = r.headers.get('set-cookie').split(';')[0];
    r = await fetch(`${base}/api/whatsapp/messages`, { headers: { cookie } });
    assert.equal(r.status, 200); const result = await r.json();
    assert.equal(result.messages.length, 1); assert.equal(result.messages[0].text, 'عايز أطلب');
    r = await fetch(`${base}/webhooks/whatsapp`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': signed(Buffer.from(raw)) }, body: raw });
    assert.equal(r.status, 200);
    await new Promise((resolve) => setTimeout(resolve, 250));
    r = await fetch(`${base}/api/whatsapp/messages`, { headers: { cookie } });
    assert.equal((await r.json()).messages.length, 1);
  } finally { await app.stop(); fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('WhatsApp inbox page and authenticated text send endpoint use server-side credentials', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dukkan-wa-send-'));
  const env = { META_APP_SECRET: secret, WHATSAPP_VERIFY_TOKEN: 'verify', WHATSAPP_ACCESS_TOKEN: 'server-token', WHATSAPP_PHONE_NUMBER_ID: '123456', WHATSAPP_GRAPH_API_VERSION: 'v23.0' };
  const app = createApp({ dataDir, env }); const port = await app.start(0); const base = `http://127.0.0.1:${port}`;
  const originalFetch = globalThis.fetch;
  try {
    let r = await fetch(`${base}/inbox`); assert.equal(r.status, 200); assert.match(await r.text(), /صندوق رسائل واتساب/);
    r = await fetch(`${base}/api/whatsapp/send`, { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({to:'201001234567',text:'مرحبا'}) }); assert.equal(r.status, 401);
    r = await fetch(`${base}/api/setup`, { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({businessName:'اختبار',password:'12345678'}) });
    const cookie = r.headers.get('set-cookie').split(';')[0];
    let request;
    globalThis.fetch = async (url, options) => { if (String(url).startsWith('https://graph.facebook.com/')) { request = { url, options }; return new Response(JSON.stringify({ messages:[{ id:'wamid.sent.1', message_status:'accepted' }] }), { status:200, headers:{'content-type':'application/json'} }); } return originalFetch(url, options); };
    r = await globalThis.fetch(`${base}/api/whatsapp/send`, { method:'POST', headers:{cookie,'content-type':'application/json'}, body:JSON.stringify({to:'+20 1001234567',text:'مرحبا'}) });
    assert.equal(r.status, 200); const result = await r.json(); assert.equal(result.status, 'accepted');
    assert.match(request.url, /graph\.facebook\.com\/v23\.0\/123456\/messages$/);
    assert.equal(request.options.headers.authorization, 'Bearer server-token');
    assert.equal(JSON.parse(request.options.body).to, '201001234567');
  } finally { globalThis.fetch = originalFetch; await app.stop(); fs.rmSync(dataDir, { recursive:true, force:true }); }
});

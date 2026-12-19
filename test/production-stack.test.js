import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseEnv, validateProductionEnv } from '../scripts/production-stack-preflight.mjs';
import { checkWhatsAppConnection } from '../scripts/check-whatsapp-live.mjs';

const valid = {
  DUKKAN_DOMAIN: 'erp.example.net',
  POSTGRES_PASSWORD: 'a'.repeat(64),
  OFFLINE_GRANT_SECRET: 'b'.repeat(64),
  SETUP_TOKEN: 'c'.repeat(64),
  DEMO_MODE: 'false',
};

test('production env parser ignores comments and parses quoted values', () => {
  assert.deepEqual(parseEnv('# hi\nDUKKAN_DOMAIN=erp.example.net\nDEMO_MODE="false"'), { DUKKAN_DOMAIN: 'erp.example.net', DEMO_MODE: 'false' });
});

test('production env gate accepts strong local secrets and rejects example/default secrets', () => {
  assert.equal(validateProductionEnv(valid).ok, true);
  assert.equal(validateProductionEnv({ ...valid, SETUP_TOKEN: 'replace-me' }).ok, false);
  assert.equal(validateProductionEnv({ ...valid, POSTGRES_PASSWORD: 'password' }).ok, false);
  assert.equal(validateProductionEnv({ ...valid, DUKKAN_DOMAIN: 'erp.example.com' }).ok, false);
});

test('WhatsApp can be required at deployment preflight and partial configuration is rejected', () => {
  const all = { ...valid, META_APP_SECRET: 'secret', WHATSAPP_VERIFY_TOKEN: 'token', WHATSAPP_ACCESS_TOKEN: 'token', WHATSAPP_PHONE_NUMBER_ID: '123456789', WHATSAPP_GRAPH_API_VERSION: 'v27.0' };
  assert.equal(validateProductionEnv(all, { requireWhatsApp: true }).ok, true);
  assert.equal(validateProductionEnv(valid, { requireWhatsApp: true }).ok, false);
  assert.equal(validateProductionEnv({ ...all, WHATSAPP_PHONE_NUMBER_ID: '' }).ok, false);
});

test('WhatsApp live credential check validates Meta response without exposing token', async () => {
  const env = { WHATSAPP_ACCESS_TOKEN: 'never-log-me', WHATSAPP_PHONE_NUMBER_ID: '123456789', WHATSAPP_GRAPH_API_VERSION: 'v27.0' };
  const result = await checkWhatsAppConnection(env, async (url, options) => {
    assert.match(url, /v27\.0\/123456789/);
    assert.equal(options.headers.authorization, 'Bearer never-log-me');
    return { ok: true, status: 200, json: async () => ({ id: '123456789', display_phone_number: '+20 100 000 0000', verified_name: 'Example', status: 'CONNECTED', quality_rating: 'GREEN' }) };
  });
  assert.equal(result.ok, true);
  assert.equal(result.phoneNumber, '+20 100 000 0000');
  assert.equal(result.accountStatus, 'CONNECTED');
  assert.equal(result.qualityRating, 'GREEN');
});

test('WhatsApp live credential check rejects invalid Meta tokens and malformed IDs', async () => {
  const badFormat = await checkWhatsAppConnection({ WHATSAPP_ACCESS_TOKEN: 'x', WHATSAPP_PHONE_NUMBER_ID: 'not-a-number', WHATSAPP_GRAPH_API_VERSION: 'v27.0' });
  assert.equal(badFormat.ok, false);
  const rejected = await checkWhatsAppConnection({ WHATSAPP_ACCESS_TOKEN: 'x', WHATSAPP_PHONE_NUMBER_ID: '123456', WHATSAPP_GRAPH_API_VERSION: 'v27.0' }, async () => ({ ok: false, status: 401, json: async () => ({ error: { message: 'Invalid OAuth access token', code: 190 } }) }));
  assert.equal(rejected.ok, false);
  assert.match(rejected.reason, /190/);
  const disconnected = await checkWhatsAppConnection({ WHATSAPP_ACCESS_TOKEN: 'x', WHATSAPP_PHONE_NUMBER_ID: '123456', WHATSAPP_GRAPH_API_VERSION: 'v27.0' }, async () => ({ ok: true, status: 200, json: async () => ({ id: '123456', status: 'DISCONNECTED' }) }));
  assert.equal(disconnected.ok, false);
  assert.match(disconnected.reason, /not connected/);
});

test('full-stack proxy keeps API and PostgreSQL private', () => {
  const compose = readFileSync(new URL('../docker-compose.full-stack.production.yml', import.meta.url), 'utf8');
  const caddy = readFileSync(new URL('../Caddyfile.full-stack', import.meta.url), 'utf8');
  assert.match(compose, /dukkan-private/);
  assert.match(compose, /expose: \["3100"\]/);
  assert.doesNotMatch(compose, /"3100:3100"/);
  assert.doesNotMatch(compose, /"5432:5432"/);
  assert.match(caddy, /handle \/api\/v1\/\*/);
  assert.match(caddy, /reverse_proxy api:3100/);
});

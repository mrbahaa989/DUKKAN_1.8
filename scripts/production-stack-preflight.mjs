#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';

export function parseEnv(source) {
  const values = {};
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (match) values[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2').trim();
  }
  return values;
}

export function validateProductionEnv(values, { requireWhatsApp = false } = {}) {
  const errors = [];
  const warnings = [];
  const domain = values.DUKKAN_DOMAIN ?? '';
  if (!domain || domain === 'erp.example.com' || !/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(domain) || domain.includes('..')) errors.push('DUKKAN_DOMAIN must be a real DNS hostname, not the example value.');
  if (!/^[a-f0-9]{64,}$/i.test(values.POSTGRES_PASSWORD ?? '')) errors.push('POSTGRES_PASSWORD must be at least 64 hexadecimal characters (URL-safe).');
  if (!/^[a-f0-9]{64,}$/i.test(values.OFFLINE_GRANT_SECRET ?? '')) errors.push('OFFLINE_GRANT_SECRET must be at least 64 hexadecimal characters.');
  if (!/^[a-f0-9]{48,}$/i.test(values.SETUP_TOKEN ?? '') || /replace|example/i.test(values.SETUP_TOKEN ?? '')) errors.push('SETUP_TOKEN must be a unique random hexadecimal value of at least 48 characters.');
  if (String(values.DEMO_MODE ?? 'false').toLowerCase() === 'true') errors.push('DEMO_MODE must be false in production.');
  const waKeys = ['META_APP_SECRET', 'WHATSAPP_VERIFY_TOKEN', 'WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_GRAPH_API_VERSION'];
  const waSet = waKeys.filter((key) => Boolean(String(values[key] ?? '').trim()));
  if (requireWhatsApp && waSet.length !== waKeys.length) errors.push(`WhatsApp configuration incomplete: ${waKeys.filter((key) => !String(values[key] ?? '').trim()).join(', ')}`);
  else if (waSet.length > 0 && waSet.length !== waKeys.length) errors.push(`Partial WhatsApp configuration: ${waKeys.filter((key) => !String(values[key] ?? '').trim()).join(', ')}`);
  else if (waSet.length === 0) warnings.push('WhatsApp Cloud API is not configured; it will remain unavailable.');
  if (waSet.length === waKeys.length && !/^v\d+\.\d+$/.test(values.WHATSAPP_GRAPH_API_VERSION)) errors.push('WHATSAPP_GRAPH_API_VERSION must look like v27.0.');
  warnings.push('ETA submission/signing is not implemented in this release. Do not issue tax documents through Dukkan until the ETA integration is implemented and officially accepted.');
  warnings.push('This check validates environment shape only; it cannot validate DNS, firewall, TLS, Meta account approval, ETA registration, or server health.');
  return { ok: errors.length === 0, errors, warnings };
}

const envPath = process.argv[2] || '.env.production';
const requireWhatsApp = process.argv.includes('--require-whatsapp');
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replaceAll('\\', '/'))) {
  if (!existsSync(envPath)) {
    console.error(`Missing ${envPath}. Copy .env.full-stack.production.example to this file and configure it.`);
    process.exit(1);
  }
  const result = validateProductionEnv(parseEnv(readFileSync(envPath, 'utf8')), { requireWhatsApp });
  for (const error of result.errors) console.error(`[FAIL] ${error}`);
  for (const warning of result.warnings) console.warn(`[WARNING] ${warning}`);
  if (!result.ok) process.exit(1);
  console.log('Production stack environment shape: PASS');
  console.log('No secrets were printed. Run the live health checks after deployment.');
}

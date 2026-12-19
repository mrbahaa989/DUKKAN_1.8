#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

const envFile = process.argv[2] || '.env';
if (!existsSync(envFile)) {
  console.error(`Missing ${envFile}. Copy .env.production.example to .env and configure it.`);
  process.exit(1);
}
const values = {};
for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  if (m && !m[1].startsWith('#')) values[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
}
const errors = [];
if (!values.DUKKAN_DOMAIN || values.DUKKAN_DOMAIN === 'erp.example.com' || !/^[a-z0-9.-]+$/i.test(values.DUKKAN_DOMAIN)) errors.push('Set a real DUKKAN_DOMAIN (DNS must point to this server).');
if (!values.SETUP_TOKEN || values.SETUP_TOKEN.length < 48 || /REPLACE|CHANGE|example/i.test(values.SETUP_TOKEN)) errors.push('SETUP_TOKEN must be a unique random value of at least 48 characters.');
if (values.DEMO_MODE === 'true') errors.push('DEMO_MODE must not be enabled for a customer installation.');
if (errors.length) {
  console.error('Production preflight failed:');
  for (const e of errors) console.error(`- ${e}`);
  process.exit(1);
}
console.log('Production environment checks passed.');
console.log('Important: this validates configuration shape only, not DNS, TLS, backups, integrations, tax compliance, or security acceptance.');

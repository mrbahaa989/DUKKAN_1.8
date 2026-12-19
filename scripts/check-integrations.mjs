#!/usr/bin/env node
import { existsSync } from 'node:fs';

const checks = [
  { name: 'Meta App Secret', key: 'META_APP_SECRET', group: 'WhatsApp', secret: true },
  { name: 'WhatsApp Verify Token', key: 'WHATSAPP_VERIFY_TOKEN', group: 'WhatsApp', secret: true },
  { name: 'WhatsApp Access Token', key: 'WHATSAPP_ACCESS_TOKEN', group: 'WhatsApp', secret: true },
  { name: 'WhatsApp Phone Number ID', key: 'WHATSAPP_PHONE_NUMBER_ID', group: 'WhatsApp' },
  { name: 'WhatsApp Graph API Version', key: 'WHATSAPP_GRAPH_API_VERSION', group: 'WhatsApp' },
  { name: 'ETA API Base URL', key: 'ETA_BASE_URL', group: 'ETA' },
  { name: 'ETA Client ID', key: 'ETA_CLIENT_ID', group: 'ETA', secret: true },
  { name: 'ETA Client Secret', key: 'ETA_CLIENT_SECRET', group: 'ETA', secret: true },
  { name: 'ETA eSeal certificate path', key: 'ETA_ESEAL_CERT_PATH', group: 'ETA', path: true },
];

let missing = 0;
for (const group of ['WhatsApp', 'ETA']) {
  console.log(`\n${group}:`);
  for (const item of checks.filter((entry) => entry.group === group)) {
    const value = process.env[item.key]?.trim() || '';
    const configured = item.path ? Boolean(value && existsSync(value)) : Boolean(value);
    if (!configured) missing += 1;
    const note = item.path && value && !existsSync(value) ? ' (المسار غير موجود)' : '';
    console.log(`  [${configured ? 'OK' : 'ناقص'}] ${item.name}${note}`);
  }
}

console.log('\nمهم: هذا فحص وجود إعدادات فقط، ولا يثبت صحة بيانات Meta/ETA أو اعتماد النظام أو نجاح الاتصال.');
console.log(`العناصر غير المضبوطة: ${missing}`);
if (missing) process.exitCode = 1;

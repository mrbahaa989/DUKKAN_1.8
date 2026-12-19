#!/usr/bin/env node
const domain = (process.env.DUKKAN_DOMAIN ?? '').trim();
if (!domain || domain === 'erp.example.com' || !/^[a-z0-9.-]+$/i.test(domain)) {
  console.error('Set DUKKAN_DOMAIN to the deployed public hostname.');
  process.exit(1);
}
const checks = [
  ['HTTPS web/PWA', `https://${domain}/health`],
  ['HTTPS PostgreSQL-backed API readiness', `https://${domain}/api/v1/health`],
];
let failed = false;
for (const [label, url] of checks) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.ok !== true) {
      failed = true;
      console.error(`[FAIL] ${label}: HTTP ${response.status}`);
    } else {
      console.log(`[PASS] ${label}: HTTP ${response.status}`);
    }
  } catch (error) {
    failed = true;
    console.error(`[FAIL] ${label}: ${error?.name === 'TimeoutError' ? 'timeout' : 'connection/TLS error'}`);
  }
}
if (failed) process.exitCode = 1;
else console.log('Public smoke checks passed. WhatsApp delivery, ETA acceptance, mobile hardware and backup restoration require separate tests.');

#!/usr/bin/env node
import { pathToFileURL } from 'node:url';

export async function checkWhatsAppConnection(env = process.env, fetchImpl = fetch) {
  const required = ['WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_GRAPH_API_VERSION'];
  const missing = required.filter((key) => !String(env[key] ?? '').trim());
  if (missing.length) return { ok: false, reason: `Missing configuration: ${missing.join(', ')}` };
  const version = String(env.WHATSAPP_GRAPH_API_VERSION).trim();
  const phoneId = String(env.WHATSAPP_PHONE_NUMBER_ID).trim();
  if (!/^v\d+\.\d+$/.test(version) || !/^[0-9]+$/.test(phoneId)) {
    return { ok: false, reason: 'Graph API version or Phone Number ID format is invalid.' };
  }
  const url = `https://graph.facebook.com/${version}/${encodeURIComponent(phoneId)}?fields=id,display_phone_number,verified_name,status,quality_rating`;
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      headers: { authorization: `Bearer ${String(env.WHATSAPP_ACCESS_TOKEN).trim()}` },
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    return { ok: false, reason: `Could not reach Meta Graph API: ${error?.name === 'TimeoutError' ? 'timeout' : 'network error'}` };
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = body?.error?.code ? ` (Meta error ${body.error.code})` : '';
    return { ok: false, status: response.status, reason: `${body?.error?.message || 'Meta rejected the credentials or Phone Number ID'}${code}` };
  }
  if (String(body?.id ?? '') !== phoneId) return { ok: false, status: response.status, reason: 'Meta response Phone Number ID did not match the configured ID.' };
  if (body.status !== 'CONNECTED') return { ok: false, status: response.status, reason: `WhatsApp number is not connected (Meta status: ${body.status ?? 'missing'}).` };
  return { ok: true, status: response.status, phoneNumber: body.display_phone_number ?? null, verifiedName: body.verified_name ?? null, accountStatus: body.status, qualityRating: body.quality_rating ?? 'NA' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await checkWhatsAppConnection();
  if (result.ok) {
    console.log('WhatsApp Cloud API credential check: PASS');
    console.log(`Phone Number ID verified. Display number: ${result.phoneNumber ?? 'not returned'}`);
    console.log(`Verified name: ${result.verifiedName ?? 'not returned'}`);
    console.log(`Number status: ${result.accountStatus}; quality: ${result.qualityRating}`);
    console.log('Note: this does not send a message or test webhook delivery.');
  } else {
    console.error(`WhatsApp Cloud API credential check: FAIL — ${result.reason}`);
    process.exitCode = 1;
  }
}

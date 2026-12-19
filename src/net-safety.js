// Outbound-request safety for URLs that the shop owner can configure (the sale webhook).
// Blocking is done at connect time, on the address that is really used, so DNS rebinding and
// hostnames that merely resolve to internal addresses are rejected as well as literal IPs.
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

export function isPrivateAddress(input) {
  let a = String(input || '').toLowerCase().replace(/^\[|\]$/g, '');
  const mapped = a.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) a = mapped[1];
  if (net.isIPv4(a)) {
    const [p, q] = a.split('.').map(Number);
    return p === 0 || p === 10 || p === 127 || (p === 100 && q >= 64 && q <= 127) || (p === 169 && q === 254)
      || (p === 172 && q >= 16 && q <= 31) || (p === 192 && q === 168) || (p === 192 && q === 0)
      || (p === 198 && (q === 18 || q === 19)) || p >= 224;
  }
  if (net.isIPv6(a)) return a === '::' || a === '::1' || /^f[cd]/.test(a) || /^fe[89ab]/.test(a) || a.startsWith('ff');
  return false;
}

const INTERNAL_NAMES = /(^localhost$|\.local$|\.internal$|\.lan$|\.home$|^metadata\.)/i;

export function isSafePublicUrl(raw, { allowLocal = false } = {}) {
  try {
    const u = new URL(String(raw || '').trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    if (u.username || u.password) return false;
    const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (!host) return false;
    if (allowLocal) return true;
    if (INTERNAL_NAMES.test(host)) return false;
    if (net.isIP(host) && isPrivateAddress(host)) return false;
    return true;
  } catch {
    return false;
  }
}

/** POST a JSON body. Resolves with the HTTP status; never follows redirects; refuses internal addresses. */
export function postJson(rawUrl, payload, { allowLocal = false, timeoutMs = 8000 } = {}) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(rawUrl); } catch (e) { return reject(e); }
    if (!isSafePublicUrl(rawUrl, { allowLocal })) return reject(Object.assign(new Error('blocked url'), { code: 'EBLOCKED' }));
    const body = Buffer.from(JSON.stringify(payload));
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request(u, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': body.length },
      timeout: timeoutMs,
      lookup(hostname, options, cb) {
        dns.lookup(hostname, options, (err, address, family) => {
          if (err) return cb(err);
          const list = Array.isArray(address) ? address : [{ address, family }];
          if (!allowLocal && list.some((x) => isPrivateAddress(x.address))) {
            return cb(Object.assign(new Error('blocked address'), { code: 'EBLOCKED' }));
          }
          return cb(null, address, family);
        });
      },
    }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
    req.on('error', reject);
    req.end(body);
  });
}

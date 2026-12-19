// Offline license keys: "payload.signature", signed with the vendor's private key (Ed25519).
// Only the public key lives here, so customers cannot make their own keys.
import crypto from 'node:crypto';

const PUBLIC_KEY = 'MCowBQYDK2VwAyEA4x8lQBk9XRSk4DcG4zqiRumbsJ0mL3JMY80BLwuDeKA=';
export const TRIAL_DAYS = 30;

const pub = () => crypto.createPublicKey({ key: Buffer.from(PUBLIC_KEY, 'base64'), format: 'der', type: 'spki' });

/** @returns {object|null} the payload when the signature is valid */
export function readKey(key) {
  try {
    const [payload, sig] = String(key || '').trim().split('.');
    if (!payload || !sig) return null;
    if (!crypto.verify(null, Buffer.from(payload), pub(), Buffer.from(sig, 'base64url'))) return null;
    return JSON.parse(Buffer.from(payload, 'base64url').toString());
  } catch {
    return null;
  }
}

/** Current license state from the saved key and the day the shop was set up. */
export function licenseState(data, now = Date.now()) {
  const k = data.license?.key ? readKey(data.license.key) : null;
  if (k) {
    const exp = k.expires ? Date.parse(k.expires) : null;
    if (!exp || exp > now) return { status: 'active', customer: k.customer, plan: k.plan, expires: k.expires || null, daysLeft: exp ? Math.ceil((exp - now) / 864e5) : null, id: k.id };
    return { status: 'expired', customer: k.customer, plan: k.plan, expires: k.expires, daysLeft: 0, id: k.id };
  }
  const start = Date.parse(data.meta?.createdAt || '') || now;
  const left = Math.ceil((start + TRIAL_DAYS * 864e5 - now) / 864e5);
  return left > 0 ? { status: 'trial', daysLeft: left } : { status: 'expired', daysLeft: 0, trial: true };
}

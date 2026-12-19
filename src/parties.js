import crypto from 'node:crypto';
import { recordAudit } from './audit-shifts.js';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export function ensureParties(data) {
  if (!Array.isArray(data.parties)) data.parties = [];
  if (!Array.isArray(data.ledgerEntries)) data.ledgerEntries = [];
}

export function upsertParty(data, { id = null, type = 'customer', name, phone = '', address = '', taxNo = '', creditLimit = 0, openingBalance = 0, actor = 'owner' }) {
  ensureParties(data);
  const cleanType = type === 'supplier' ? 'supplier' : 'customer';
  const cleanName = String(name || '').trim().slice(0, 120);
  if (!cleanName) return { error: 'Party name is required' };

  const limit = r2(creditLimit);
  if (!Number.isFinite(limit) || limit < 0) return { error: 'Invalid credit limit' };

  const openBal = r2(openingBalance);
  if (!Number.isFinite(openBal)) return { error: 'Invalid opening balance' };

  if (id) {
    const existing = data.parties.find((p) => p.id === id);
    if (!existing) return { error: 'Party not found' };
    const before = { ...existing };
    existing.type = cleanType;
    existing.name = cleanName;
    existing.phone = String(phone || '').trim().slice(0, 40);
    existing.address = String(address || '').trim().slice(0, 200);
    existing.taxNo = String(taxNo || '').trim().slice(0, 50);
    existing.creditLimit = limit;
    existing.updatedAt = new Date().toISOString();

    recordAudit(data, {
      action: 'party.update',
      entity: 'party',
      entityId: existing.id,
      actor,
      before,
      after: existing,
    });
    return { party: existing };
  }

  const party = {
    id: crypto.randomUUID(),
    code: `${cleanType === 'supplier' ? 'SUP' : 'CUS'}-${data.parties.length + 1}`,
    type: cleanType,
    name: cleanName,
    phone: String(phone || '').trim().slice(0, 40),
    address: String(address || '').trim().slice(0, 200),
    taxNo: String(taxNo || '').trim().slice(0, 50),
    creditLimit: limit,
    openingBalance: openBal,
    balance: openBal,
    active: true,
    createdAt: new Date().toISOString(),
  };

  data.parties.push(party);

  if (openBal !== 0) {
    data.ledgerEntries.unshift({
      id: crypto.randomUUID(),
      partyId: party.id,
      kind: 'opening',
      amount: openBal,
      balanceAfter: openBal,
      ref: party.code,
      note: 'Opening balance',
      by: actor,
      at: party.createdAt,
    });
  }

  recordAudit(data, {
    action: 'party.create',
    entity: 'party',
    entityId: party.id,
    actor,
    after: party,
  });

  return { party };
}

export function checkCreditLimit(data, partyId, additionalDebit = 0) {
  ensureParties(data);
  if (!partyId) return { ok: true };
  const party = data.parties.find((p) => p.id === partyId);
  if (!party) return { ok: false, error: 'Party not found' };
  const inc = r2(additionalDebit);
  if (party.type === 'customer' && party.creditLimit > 0) {
    const projected = r2((Number(party.balance) || 0) + inc);
    if (projected > party.creditLimit) {
      return {
        ok: false,
        error: `Credit limit exceeded for ${party.name} (${projected} > ${party.creditLimit})`,
        code: 'credit_limit',
      };
    }
  }
  return { ok: true, party };
}

export function recordLedgerEntry(data, { partyId, kind = 'payment', amount = 0, ref = '', note = '', actor = 'owner' }) {
  ensureParties(data);
  const party = data.parties.find((p) => p.id === partyId);
  if (!party) return { error: 'Party not found' };

  const amt = r2(amount);
  if (!Number.isFinite(amt) || amt <= 0) return { error: 'Amount must be greater than zero' };

  // kind: 'debit' (increases receivable/payable) or 'credit'/'payment' (reduces balance)
  const isDebit = kind === 'debit' || kind === 'invoice_credit' || kind === 'bill_credit';
  const delta = isDebit ? amt : -amt;

  if (isDebit) {
    const chk = checkCreditLimit(data, party.id, amt);
    if (!chk.ok) return { error: chk.error, code: chk.code };
  }

  const beforeBal = r2(party.balance || 0);
  const afterBal = r2(beforeBal + delta);
  party.balance = afterBal;
  party.updatedAt = new Date().toISOString();

  const entry = {
    id: crypto.randomUUID(),
    partyId: party.id,
    kind: isDebit ? 'debit' : 'payment',
    amount: amt,
    delta,
    balanceAfter: afterBal,
    ref: String(ref || '').trim().slice(0, 60),
    note: String(note || '').trim().slice(0, 200),
    by: actor,
    at: new Date().toISOString(),
  };

  data.ledgerEntries.unshift(entry);

  recordAudit(data, {
    action: isDebit ? 'party.debit' : 'party.payment',
    entity: 'party',
    entityId: party.id,
    actor,
    before: { balance: beforeBal },
    after: { balance: afterBal, entryId: entry.id, amount: amt },
  });

  return { party, entry };
}

export function getPartyStatement(data, partyId) {
  ensureParties(data);
  const party = data.parties.find((p) => p.id === partyId);
  if (!party) return null;
  const entries = (data.ledgerEntries || []).filter((e) => e.partyId === partyId);
  return { party, entries };
}

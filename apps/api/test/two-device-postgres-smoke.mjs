import pg from 'pg';
import { createHash, randomBytes, randomUUID, scrypt as scryptCallback } from 'node:crypto';
import { promisify } from 'node:util';

const { Pool } = pg;
const scrypt = promisify(scryptCallback);
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
const api = process.env.API_BASE_URL ?? 'http://127.0.0.1:3199';
const sha256 = (v) => createHash('sha256').update(v).digest('hex');
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const waitForApi = async () => {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    try { const r = await fetch(`${api}/api/v1/health`); if (r.ok) return; } catch { /* startup */ }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('API did not become healthy within 30 seconds');
};
const json = async (url, options = {}) => {
  const response = await fetch(url, { ...options, headers: { 'content-type': 'application/json', ...(options.headers ?? {}) } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${response.status} ${JSON.stringify(body)}`);
  return body;
};

let tenantId, branchId, userId, deviceA, deviceB, tokenA, tokenB, productId, customerId;
let saleEventId, saleEntityId, offlineGrant;
const username = `ci-${randomUUID().slice(0, 8)}`;
const password = 'CI-Test-Only-Password-2026!';
try {
  await waitForApi();
  const client = await pool.connect();
  try {
    await client.query('begin');
    tenantId = randomUUID(); branchId = randomUUID(); userId = randomUUID();
    deviceA = randomUUID(); deviceB = randomUUID(); productId = randomUUID(); customerId = randomUUID();
    tokenA = randomBytes(32).toString('base64url'); tokenB = randomBytes(32).toString('base64url');
    await client.query('insert into tenants(id,name,currency,default_tax_rate,legal_name,tax_registration_number,eta_activity_code) values($1,$2,$3,0,$4,$5,$6)',
      [tenantId, 'CI two-device tenant', 'EGP', 'CI test company', '123456789', 'CI']);
    await client.query('insert into branches(id,tenant_id,name,code,active) values($1,$2,$3,$4,true)', [branchId,tenantId,'CI Branch','CIB']);
    const role = await client.query("insert into roles(tenant_id,code,name) values($1,'owner','مالك الاختبار') returning id", [tenantId]);
    await client.query('insert into role_permissions(role_id,permission_code) select $1,code from permissions on conflict do nothing', [role.rows[0].id]);
    const salt = randomBytes(16).toString('hex');
    const derived = await scrypt(password, salt, 64);
    const passwordHash = `scrypt$${salt}$${Buffer.from(derived).toString('hex')}`;
    await client.query('insert into app_users(id,tenant_id,username,display_name,password_hash) values($1,$2,$3,$4,$5)', [userId,tenantId,username,'CI Owner',passwordHash]);
    await client.query('insert into user_roles(user_id,role_id) values($1,$2)', [userId,role.rows[0].id]);
    const accountRows = [
      ['1000','خزينة','asset'],['1010','بنك','asset'],['1020','بطاقات','asset'],['1100','عملاء','asset'],
      ['1200','مخزون','asset'],['2100','ضريبة مستحقة','liability'],['2200','أرصدة دائنة للعملاء','liability'],['4000','مبيعات','revenue'],
      ['4100','خصومات','revenue'],['4200','مردودات ومسموحات المبيعات','revenue'],['5000','تكلفة بضاعة','expense'],
    ];
    for (const [code,name,type] of accountRows) {
      await client.query('insert into accounts(tenant_id,code,name,account_type) values($1,$2,$3,$4) on conflict(tenant_id,code) do nothing', [tenantId,code,name,type]);
    }
    await client.query('insert into customers(id,tenant_id,name,customer_type,credit_limit) values($1,$2,$3,$4,1000)', [customerId,tenantId,'CI Customer','business']);
    await client.query('insert into products(id,tenant_id,sku,name,unit,price,cost,stock,active) values($1,$2,$3,$4,$5,10,2,5,true)', [productId,tenantId,'CI-1','اختبار صنف','قطعة']);
    await client.query('insert into branch_product_stock(tenant_id,branch_id,product_id,stock,avg_cost,initialized) values($1,$2,$3,5,2,true)', [tenantId,branchId,productId]);
    await client.query('insert into devices(id,tenant_id,branch_id,name,token_hash) values($1,$2,$3,$4,$5),($6,$2,$3,$7,$8)',
      [deviceA,tenantId,branchId,'CI Device A',sha256(tokenA),deviceB,'CI Device B',sha256(tokenB)]);
    await client.query('commit');
  } catch (error) { await client.query('rollback'); throw error; }
  finally { client.release(); }

  const login = await json(`${api}/api/v1/auth/login`, { method:'POST', body:JSON.stringify({ tenantId, username, password }) });
  offlineGrant = login.offlineGrant;
  assert(typeof offlineGrant === 'string' && offlineGrant.length > 20, 'owner login did not issue offline grant');
  const makeSaleEvent = (deviceId, quantity, unitPrice) => ({
    eventId: randomUUID(), deviceId, sequence: 1, actorGrant: offlineGrant,
    type:'sale.created', entityId:randomUUID(), occurredAt:new Date().toISOString(),
    payload:{ items:[{productId,quantity,unitPrice}], subtotal:quantity*unitPrice, discountAmount:0, taxRate:0, taxAmount:0,
      total:quantity*unitPrice, paid:quantity*unitPrice, paymentMethod:'cash', customerId },
  });
  // Prepare both offline outbox events before either device reconnects.
  const eventA = makeSaleEvent(deviceA,4,10);
  const eventB = makeSaleEvent(deviceB,2,10);
  eventA.payload.paid = 25; // full invoice plus a partial receipt must appear as two statement rows
  saleEventId=eventA.eventId; saleEntityId=eventA.entityId;
  const accepted = await json(`${api}/api/v1/sync/push`, { method:'POST', headers:{authorization:`Bearer ${tokenA}`}, body:JSON.stringify({deviceId:deviceA,events:[eventA]}) });
  assert(accepted.accepted?.includes(saleEventId), 'first device sale was not accepted');

  const rejected = await json(`${api}/api/v1/sync/push`, { method:'POST', headers:{authorization:`Bearer ${tokenB}`}, body:JSON.stringify({deviceId:deviceB,events:[eventB]}) });
  assert(rejected.rejected?.some((x) => x.eventId === eventB.eventId), 'second device sale should be rejected because only one unit remains');

  const replay = await json(`${api}/api/v1/sync/push`, { method:'POST', headers:{authorization:`Bearer ${tokenA}`}, body:JSON.stringify({deviceId:deviceA,events:[eventA]}) });
  assert(replay.duplicates?.includes(saleEventId), 'replayed first device event was not deduplicated');

  const pulled = await json(`${api}/api/v1/sync/pull?deviceId=${deviceB}&after=0`, { headers:{authorization:`Bearer ${tokenB}`} });
  assert(pulled.events?.some((x) => x.event_id === saleEventId), 'second device did not pull the first device event');

  // Complete a cash return and ensure the customer statement shows both the return and its cash settlement.
  const returnEvent = { eventId:randomUUID(), deviceId:deviceA, sequence:2, actorGrant:offlineGrant, type:'sale.returned',
    entityId:randomUUID(), occurredAt:new Date(Date.now()+1000).toISOString(),
    payload:{ saleId:saleEntityId, items:[{productId,quantity:1}], refundMethod:'cash' } };
  const returned = await json(`${api}/api/v1/sync/push`, { method:'POST', headers:{authorization:`Bearer ${tokenA}`}, body:JSON.stringify({deviceId:deviceA,events:[returnEvent]}) });
  assert(returned.accepted?.includes(returnEvent.eventId), 'cash sale return was not accepted');

  const result = await pool.query('select b.stock from branch_product_stock b where b.tenant_id=$1 and b.branch_id=$2 and b.product_id=$3', [tenantId,branchId,productId]);
  assert(Number(result.rows[0]?.stock) === 2, `expected server branch stock 2 after return, got ${result.rows[0]?.stock}`);
  const journal = await pool.query('select coalesce(sum(l.debit),0)::numeric as debit,coalesce(sum(l.credit),0)::numeric as credit from journal_lines l join journal_entries e on e.id=l.entry_id where e.id=any($1::uuid[])', [[saleEntityId,returnEvent.entityId]]);
  assert(Number(journal.rows[0].debit) === Number(journal.rows[0].credit), 'sale or return journal is not balanced');
  const ledger = await pool.query('select line_no,debit,credit,source_event_id from party_ledger where tenant_id=$1 and customer_id=$2 and document_id in ($3,$4) order by occurred_at,id', [tenantId,customerId,saleEntityId,returnEvent.entityId]);
  assert(ledger.rowCount === 4, `expected invoice, receipt, return and cash refund ledger rows, got ${ledger.rowCount}`);
  assert(Number(ledger.rows[0].debit) === 40 && Number(ledger.rows[0].credit) === 0, 'customer invoice row is incorrect');
  assert(Number(ledger.rows[1].debit) === 0 && Number(ledger.rows[1].credit) === 25, 'immediate customer receipt row is incorrect');
  assert(Number(ledger.rows[2].credit) === 10 && ledger.rows[2].source_event_id === returnEvent.eventId, 'customer return ledger row is incorrect');
  assert(Number(ledger.rows[3].debit) === 10 && ledger.rows[3].source_event_id === returnEvent.eventId, 'cash refund settlement row is incorrect');
  console.log(JSON.stringify({ ok:true, scenario:'two-device offline conflict + idempotent retry + remote pull + sale return cash settlement + customer statement', acceptedByDeviceA:2, rejectedByDeviceB:1, duplicateReplay:true, branchStock:Number(result.rows[0].stock), balancedJournals:true, customerLedgerRows:ledger.rowCount, customerDue:15 }));
} finally {
  if (tenantId) {
    const cleanup = await pool.connect();
    try {
      await cleanup.query('begin');
      // Delete in FK dependency order so the integration test leaves no CI fixtures behind.
      await cleanup.query('delete from audit_log where tenant_id=$1', [tenantId]);
      await cleanup.query('delete from sync_events where tenant_id=$1', [tenantId]);
      await cleanup.query('delete from party_ledger where tenant_id=$1', [tenantId]);
      await cleanup.query('delete from eta_document_queue where tenant_id=$1', [tenantId]);
      await cleanup.query('delete from journal_lines where entry_id in (select id from journal_entries where tenant_id=$1)', [tenantId]);
      await cleanup.query('delete from journal_entries where tenant_id=$1', [tenantId]);
      await cleanup.query('delete from inventory_movements where tenant_id=$1', [tenantId]);
      await cleanup.query('delete from sale_return_items where return_id in (select id from sales_returns where tenant_id=$1)', [tenantId]);
      await cleanup.query('delete from sales_returns where tenant_id=$1', [tenantId]);
      await cleanup.query('delete from sale_items where sale_id in (select id from sales where tenant_id=$1)', [tenantId]);
      await cleanup.query('delete from sales where tenant_id=$1', [tenantId]);
      await cleanup.query('delete from devices where tenant_id=$1', [tenantId]);
      await cleanup.query('delete from branch_product_stock where tenant_id=$1', [tenantId]);
      await cleanup.query('delete from products where tenant_id=$1', [tenantId]);
      await cleanup.query('delete from customers where tenant_id=$1', [tenantId]);
      await cleanup.query('delete from app_users where tenant_id=$1', [tenantId]);
      await cleanup.query('delete from roles where tenant_id=$1', [tenantId]);
      await cleanup.query('delete from accounts where tenant_id=$1', [tenantId]);
      await cleanup.query('delete from branches where tenant_id=$1', [tenantId]);
      await cleanup.query('delete from tenants where id=$1', [tenantId]);
      await cleanup.query('commit');
    } catch (error) {
      await cleanup.query('rollback').catch(() => {});
      console.error('Smoke-test fixture cleanup failed:', error.message);
    } finally { cleanup.release(); }
  }
  await pool.end();
}

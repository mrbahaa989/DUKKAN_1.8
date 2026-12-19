import pg from 'pg';
import { randomUUID } from 'node:crypto';

const {
  DATABASE_URL,
  TENANT_NAME,
  BRANCH_NAME = 'الفرع الرئيسي',
  BRANCH_CODE = 'MAIN',
  CURRENCY = 'EGP',
  TENANT_TAX_RATE = '0',
} = process.env;
if (!DATABASE_URL || !TENANT_NAME?.trim()) throw new Error('DATABASE_URL and TENANT_NAME are required');
if (!/^[A-Z]{3}$/.test(CURRENCY)) throw new Error('CURRENCY must be a 3-letter uppercase code, e.g. EGP');
if (!/^[A-Za-z0-9_-]{2,30}$/.test(BRANCH_CODE)) throw new Error('BRANCH_CODE must be 2-30 letters, digits, underscores or hyphens');
const taxRate = Number(TENANT_TAX_RATE);
if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) throw new Error('TENANT_TAX_RATE must be between 0 and 100');

const tenantId = randomUUID();
const branchId = randomUUID();
const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 1 });
try {
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query(
      'insert into tenants(id,name,currency,default_tax_rate) values($1,$2,$3,$4)',
      [tenantId, TENANT_NAME.trim(), CURRENCY, taxRate],
    );
    await client.query(
      'insert into branches(id,tenant_id,name,code,active) values($1,$2,$3,$4,true)',
      [branchId, tenantId, BRANCH_NAME.trim(), BRANCH_CODE.toUpperCase()],
    );

    const accounts = [
      ['1000','الخزينة','asset'],['1010','البنك','asset'],['1020','تحصيلات البطاقات','asset'],
      ['1100','العملاء','asset'],['1200','المخزون','asset'],['1300','ضريبة قيمة مضافة قابلة للخصم','asset'],
      ['2000','الموردون','liability'],['2100','ضريبة قيمة مضافة مستحقة','liability'],['2200','أرصدة دائنة للعملاء','liability'],
      ['3000','أرصدة افتتاحية وحقوق ملكية','equity'],['4000','إيرادات المبيعات','revenue'],
      ['4100','خصومات المبيعات','revenue'],['4200','مردودات ومسموحات المبيعات','revenue'],
      ['4300','أرباح تسويات المخزون','revenue'],['4400','أرباح فروق مردودات المشتريات','revenue'],
      ['5000','تكلفة البضاعة المباعة','expense'],['5200','مصروف عجز وتالف المخزون','expense'],['5300','خسائر فروق مردودات المشتريات','expense'],
    ];
    for (const [code, name, type] of accounts) {
      await client.query(
        'insert into accounts(tenant_id,code,name,account_type) values($1,$2,$3,$4)',
        [tenantId, code, name, type],
      );
    }

    const roles = [
      ['owner','مالك الشركة'],['manager','مدير الفرع'],['cashier','كاشير'],
    ];
    for (const [code, name] of roles) {
      await client.query('insert into roles(tenant_id,code,name) values($1,$2,$3)', [tenantId, code, name]);
    }
    await client.query(
      `insert into role_permissions(role_id,permission_code)
       select r.id,p.code from roles r cross join permissions p
       where r.tenant_id=$1 and r.code='owner'`, [tenantId],
    );
    await client.query(
      `insert into role_permissions(role_id,permission_code)
       select r.id,p.code from roles r cross join permissions p
       where r.tenant_id=$1 and r.code='manager'
         and p.code = any($2::text[])`,
      [tenantId, ['pos.sell','sales.view','sales.return','inventory.manage','inventory.opening','products.manage','products.view','accounting.view','reports.view','purchases.create','purchases.view','purchases.return','suppliers.manage','customers.manage','parties.view','parties.payment','eta.documents.view','audit.view','devices.manage']],
    );
    await client.query(
      `insert into role_permissions(role_id,permission_code)
       select r.id,p.code from roles r cross join permissions p
       where r.tenant_id=$1 and r.code='cashier'
         and p.code = any($2::text[])`,
      [tenantId, ['pos.sell','sales.view','products.view']],
    );
    await client.query('commit');
    process.stdout.write(JSON.stringify({ tenantId, branchId, tenantName: TENANT_NAME.trim(), branchName: BRANCH_NAME.trim(), currency: CURRENCY, defaultTaxRate: taxRate }, null, 2) + '\n');
    process.stdout.write('Save these IDs securely. Next create the owner with bootstrap-owner.mjs, then enroll each device.\n');
  } catch (error) { await client.query('rollback'); throw error; }
  finally { client.release(); }
} finally { await pool.end(); }

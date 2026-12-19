import { BadRequestException, Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { PG_POOL } from '../database/database.module';
import { SessionAuthGuard, PermissionsGuard } from '../auth/auth.guard';
import { RequirePermissions } from '../auth/permissions';

@Controller('parties')
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class PartiesController {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  @Get('customers')
  @RequirePermissions('parties.view')
  async customers(@Req() req: any, @Query('q') q?: string) {
    const result = await this.pool.query(
      `select c.id,c.name,c.phone,c.email,c.tax_registration_number,c.customer_type,c.credit_limit,c.active,
         coalesce(sum(l.debit-l.credit),0)::numeric(14,2) as balance
       from customers c left join party_ledger l on l.tenant_id=c.tenant_id and l.customer_id=c.id and l.party_type='customer'
         and ($2::uuid is null or l.branch_id=$2)
       where c.tenant_id=$1 and ($3::text is null or c.name ilike '%'||$3||'%' or coalesce(c.phone,'') ilike '%'||$3||'%')
       group by c.id order by c.name limit 500`,
      [req.auth.tenantId, req.auth.branchId, q?.trim() || null],
    );
    return result.rows;
  }

  @Post('customers')
  @RequirePermissions('customers.manage')
  async createCustomer(@Req() req: any, @Body() body: any) {
    const name = String(body.name ?? '').trim();
    if (name.length < 2 || name.length > 180) throw new BadRequestException('اسم العميل مطلوب (من حرفين إلى 180 حرفًا).');
    const customerType = String(body.customerType ?? 'individual');
    if (!['individual','business','government','foreign'].includes(customerType)) throw new BadRequestException('نوع العميل غير مدعوم.');
    const creditLimit = Number(body.creditLimit ?? 0);
    if (!Number.isFinite(creditLimit) || creditLimit < 0 || creditLimit > 999999999999.99) throw new BadRequestException('حد الائتمان غير صحيح.');
    const id = randomUUID();
    const created = await this.pool.query(
      `insert into customers(id,tenant_id,name,phone,email,tax_registration_number,national_id,address,customer_type,credit_limit,eta_party_type)
       values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       returning id,name,phone,email,tax_registration_number,national_id,address,customer_type,credit_limit,active`,
      [id,req.auth.tenantId,name,body.phone?.toString().trim() || null,body.email?.toString().trim() || null,
       body.taxRegistrationNumber?.toString().trim() || null,body.nationalId?.toString().trim() || null,
       body.address?.toString().trim() || null,customerType,creditLimit,customerType === 'individual' ? 'P' : customerType === 'foreign' ? 'F' : 'B'],
    );
    await this.pool.query(
      `insert into audit_log(tenant_id,branch_id,user_id,action,entity_type,entity_id,details)
       values($1,$2,$3,'customer.created','customer',$4,$5)`,
      [req.auth.tenantId,req.auth.branchId,req.auth.userId,id,JSON.stringify({name,customerType})],
    );
    return created.rows[0];
  }

  @Get('customers/:id/ledger')
  @RequirePermissions('parties.view')
  async customerLedger(@Req() req: any, @Param('id') id: string) {
    const customer = await this.pool.query('select id,name,phone,tax_registration_number,credit_limit from customers where id=$1 and tenant_id=$2', [id,req.auth.tenantId]);
    if (!customer.rowCount) throw new BadRequestException('العميل غير موجود في الشركة.');
    const ledger = await this.pool.query(
      `select id,document_type,document_id,description,debit,credit,occurred_at
       from party_ledger where tenant_id=$1 and party_type='customer' and customer_id=$2
         and ($3::uuid is null or branch_id=$3)
       order by occurred_at,id`, [req.auth.tenantId,id,req.auth.branchId],
    );
    const balance = ledger.rows.reduce((sum: number,row: any)=>sum+Number(row.debit)-Number(row.credit),0);
    return {party:customer.rows[0],entries:ledger.rows,balance:Number(balance.toFixed(2)),balanceLabel:balance>=0?'مديونية على العميل':'رصيد دائن للعميل'};
  }

  @Get('suppliers/:id/ledger')
  @RequirePermissions('parties.view')
  async supplierLedger(@Req() req: any, @Param('id') id: string) {
    const supplier = await this.pool.query('select id,name,phone,tax_number from suppliers where id=$1 and tenant_id=$2', [id,req.auth.tenantId]);
    if (!supplier.rowCount) throw new BadRequestException('المورد غير موجود في الشركة.');
    const ledger = await this.pool.query(
      `select id,document_type,document_id,description,debit,credit,occurred_at
       from party_ledger where tenant_id=$1 and party_type='supplier' and supplier_id=$2
         and ($3::uuid is null or branch_id=$3)
       order by occurred_at,id`, [req.auth.tenantId,id,req.auth.branchId],
    );
    const balance = ledger.rows.reduce((sum: number,row: any)=>sum+Number(row.credit)-Number(row.debit),0);
    return {party:supplier.rows[0],entries:ledger.rows,balance:Number(balance.toFixed(2)),balanceLabel:balance>=0?'مستحق للمورد':'رصيد دائن لدى المورد'};
  }

  @Get('summary')
  @RequirePermissions('parties.view')
  async summary(@Req() req: any) {
    const result = await this.pool.query(
      `select
        coalesce((select sum(debit-credit) from party_ledger where tenant_id=$1 and party_type='customer' and ($2::uuid is null or branch_id=$2)),0)::numeric(14,2) as customer_receivables,
        coalesce((select sum(credit-debit) from party_ledger where tenant_id=$1 and party_type='supplier' and ($2::uuid is null or branch_id=$2)),0)::numeric(14,2) as supplier_payables,
        (select count(*)::int from customers where tenant_id=$1 and active=true) as customers_count,
        (select count(*)::int from suppliers where tenant_id=$1 and active=true) as suppliers_count`,
      [req.auth.tenantId,req.auth.branchId],
    );
    return result.rows[0];
  }
}

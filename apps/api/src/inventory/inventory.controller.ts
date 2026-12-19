import { BadRequestException, Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { Pool } from 'pg';
import { Inject } from '@nestjs/common';
import { PG_POOL } from '../database/database.module';
import { randomUUID } from 'node:crypto';
import { SessionAuthGuard, PermissionsGuard } from '../auth/auth.guard';
import { RequirePermissions } from '../auth/permissions';
import { OpeningBalancesDto } from './dto';

@Controller('inventory')
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class InventoryController {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  @Post('opening-balances')
  @RequirePermissions('inventory.opening')
  async setOpeningBalances(@Req() req: any, @Body() dto: OpeningBalancesDto) {
    const actor = req.auth;
    if (actor.branchId && actor.branchId !== dto.branchId) throw new BadRequestException('لا يمكنك ضبط رصيد فرع آخر.');
    if (!dto.balances.length) throw new BadRequestException('أدخل رصيد صنف واحد على الأقل.');
    const seen = new Set<string>();
    for (const line of dto.balances) {
      if (seen.has(line.productId)) throw new BadRequestException('لا تكرر الصنف نفسه في رصيد أول المدة.');
      seen.add(line.productId);
    }
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      const branch = await client.query('select id from branches where id=$1 and tenant_id=$2 and active=true for update', [dto.branchId, actor.tenantId]);
      if (!branch.rowCount) throw new BadRequestException('الفرع غير موجود أو غير نشط.');
      const changed: string[] = [];
      let openingValue = 0;
      for (const line of dto.balances) {
        const product = await client.query('select id from products where id=$1 and tenant_id=$2 and active=true', [line.productId, actor.tenantId]);
        if (!product.rowCount) throw new BadRequestException(`الصنف ${line.productId} غير موجود أو غير نشط في الشركة.`);
        const result = await client.query(
          `insert into branch_product_stock(tenant_id,branch_id,product_id,stock,avg_cost,initialized,updated_at)
           values($1,$2,$3,$4,$5,true,now())
           on conflict(branch_id,product_id) do update set stock=excluded.stock,initialized=true,updated_at=now()
           where branch_product_stock.initialized=false
           returning product_id`,
          [actor.tenantId, dto.branchId, line.productId, line.quantity, line.unitCost],
        );
        if (!result.rowCount) throw new BadRequestException(`تم ضبط رصيد الصنف ${line.productId} من قبل؛ لا يمكن استبداله كرصيد أول مدة. استخدم تسوية مخزون بدلًا من ذلك.`);
        const lineValue = Math.round(line.quantity * line.unitCost * 100) / 100;
        if (!Number.isFinite(lineValue) || lineValue > 999999999999.99 || openingValue + lineValue > 999999999999.99) {
          throw new BadRequestException('قيمة رصيد أول المدة تتجاوز الحد المالي المدعوم. قسّم الإدخال أو راجع الكمية وتكلفة الوحدة.');
        }
        openingValue = Math.round((openingValue + lineValue) * 100) / 100;
        await client.query(
          `update products set stock=(select coalesce(sum(stock),0) from branch_product_stock where tenant_id=$1 and product_id=$2 and initialized=true),updated_at=now() where id=$2 and tenant_id=$1`,
          [actor.tenantId, line.productId],
        );
        await client.query(
          `insert into inventory_movements(id,tenant_id,branch_id,product_id,kind,quantity,reference_id,device_id)
           values(gen_random_uuid(),$1,$2,$3,'opening',$4,$3::text,null)`,
          [actor.tenantId, dto.branchId, line.productId, line.quantity],
        );
        await client.query(
          `insert into audit_log(tenant_id,branch_id,user_id,action,entity_type,entity_id,details)
           values($1,$2,$3,'inventory.opening_balance','product',$4,$5)`,
          [actor.tenantId, dto.branchId, actor.userId, line.productId, JSON.stringify({ quantity: line.quantity })],
        );
        changed.push(line.productId);
      }
      if (openingValue > 0) {
        const accounts = await client.query("select code from accounts where tenant_id=$1 and code in ('1200','3000')", [actor.tenantId]);
        if (accounts.rowCount !== 2) throw new BadRequestException('لا يمكن ترحيل رصيد أول المدة؛ حساب المخزون أو الأرصدة الافتتاحية غير موجود.');
        const journalId = randomUUID();
        await client.query('insert into journal_entries(id,tenant_id,branch_id,description,created_at) values($1,$2,$3,$4,now())', [journalId, actor.tenantId, dto.branchId, 'قيد افتتاحي لرصيد أول المدة']);
        await client.query("insert into journal_lines(entry_id,account_code,debit,credit) values($1,'1200',$2,0),($1,'3000',0,$2)", [journalId, openingValue]);
      }
      await client.query('commit');
      return { ok: true, branchId: dto.branchId, initializedProducts: changed.length, openingInventoryValue: openingValue, productIds: changed };
    } catch (error) { await client.query('rollback'); throw error; } finally { client.release(); }
  }

}

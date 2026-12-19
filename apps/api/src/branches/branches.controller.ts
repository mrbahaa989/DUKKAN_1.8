import { BadRequestException, Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { PG_POOL } from '../database/database.module';
import { SessionAuthGuard, PermissionsGuard } from '../auth/auth.guard';
import { RequirePermissions } from '../auth/permissions';
import { CreateBranchDto } from './dto';

@Controller('branches')
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class BranchesController {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  @Get()
  @RequirePermissions('products.view')
  async list(@Req() req: any) {
    const result = await this.pool.query(
      `select id,name,code,active,created_at from branches
       where tenant_id=$1 and ($2::uuid is null or id=$2)
       order by name`, [req.auth.tenantId, req.auth.branchId],
    );
    return result.rows;
  }

  @Post()
  @RequirePermissions('branches.manage')
  async create(@Req() req: any, @Body() dto: CreateBranchDto) {
    if (!req.auth.roleCodes.includes('owner')) throw new BadRequestException('إنشاء الفروع متاح لمالك الشركة فقط.');
    const id = randomUUID();
    const code = dto.code.trim().toUpperCase();
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      const branch = await client.query(
        `insert into branches(id,tenant_id,name,code,active) values($1,$2,$3,$4,true)
         returning id,name,code,active,created_at`,
        [id, req.auth.tenantId, dto.name.trim(), code],
      );
      await client.query(
        `insert into branch_product_stock(tenant_id,branch_id,product_id,stock,avg_cost,initialized)
         select p.tenant_id,$2,p.id,0,p.cost,false from products p
         where p.tenant_id=$1 on conflict(branch_id,product_id) do nothing`,
        [req.auth.tenantId, id],
      );
      await client.query(
        `insert into audit_log(tenant_id,branch_id,user_id,action,entity_type,entity_id,details)
         values($1,$2,$3,'branch.created','branch',$4,$5)`,
        [req.auth.tenantId, id, req.auth.userId, id, JSON.stringify({ name: dto.name.trim(), code })],
      );
      await client.query('commit');
      return { ...branch.rows[0], inventorySetupRequired: true, message: 'تم إنشاء الفرع. اضبط أرصدة أول المدة قبل تسجيل أي حركة مخزون.' };
    } catch (error) { await client.query('rollback'); throw error; }
    finally { client.release(); }
  }
}

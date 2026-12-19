import { BadRequestException, Body, Controller, Get, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { PG_POOL } from '../database/database.module';
import { SessionAuthGuard, PermissionsGuard } from '../auth/auth.guard';
import { RequirePermissions } from '../auth/permissions';
import { SupplierDto, UpdateSupplierDto } from './dto';

@Controller('suppliers')
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class SuppliersController {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}
  @Get()
  @RequirePermissions('suppliers.manage')
  async list(@Req() req: any) {
    return (await this.pool.query('select id,name,phone,tax_number,active,created_at from suppliers where tenant_id=$1 order by name', [req.auth.tenantId])).rows;
  }
  @Post()
  @RequirePermissions('suppliers.manage')
  async create(@Req() req: any, @Body() dto: SupplierDto) {
    const id = randomUUID();
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      const result = await client.query(
        'insert into suppliers(id,tenant_id,name,phone,tax_number) values($1,$2,$3,$4,$5) returning id,name,phone,tax_number,active',
        [id, req.auth.tenantId, dto.name.trim(), dto.phone?.trim() || null, dto.taxNumber?.trim() || null],
      );
      await client.query(
        `insert into audit_log(tenant_id,branch_id,user_id,action,entity_type,entity_id,details)
         values($1,$2,$3,'supplier.created','supplier',$4,$5)`,
        [req.auth.tenantId, req.auth.branchId, req.auth.userId, id, JSON.stringify({ name: dto.name })],
      );
      await client.query('commit');
      return result.rows[0];
    } catch (error) { await client.query('rollback'); throw error; } finally { client.release(); }
  }
  @Patch(':id')
  @RequirePermissions('suppliers.manage')
  async update(@Req() req: any, @Body() dto: UpdateSupplierDto) {
    const id = req.params.id as string;
    if (!dto.name && !dto.phone && !dto.taxNumber) throw new BadRequestException('أدخل حقلًا واحدًا على الأقل لتحديث المورد.');
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      const result = await client.query(
        `update suppliers set name=coalesce($1,name),phone=coalesce($2,phone),tax_number=coalesce($3,tax_number)
         where id=$4 and tenant_id=$5 returning id,name,phone,tax_number,active`,
        [dto.name?.trim() || null, dto.phone?.trim() || null, dto.taxNumber?.trim() || null, id, req.auth.tenantId],
      );
      if (!result.rowCount) throw new BadRequestException('المورد غير موجود.');
      await client.query(
        `insert into audit_log(tenant_id,branch_id,user_id,action,entity_type,entity_id,details)
         values($1,$2,$3,'supplier.updated','supplier',$4,$5)`,
        [req.auth.tenantId, req.auth.branchId, req.auth.userId, id, JSON.stringify(dto)],
      );
      await client.query('commit');
      return result.rows[0];
    } catch (error) { await client.query('rollback'); throw error; } finally { client.release(); }
  }
}

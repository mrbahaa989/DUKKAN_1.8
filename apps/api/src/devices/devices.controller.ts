import { BadRequestException, Body, Controller, Delete, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { PG_POOL } from '../database/database.module';
import { SessionAuthGuard, PermissionsGuard } from '../auth/auth.guard';
import { RequirePermissions } from '../auth/permissions';

@Controller('devices')
@UseGuards(SessionAuthGuard,PermissionsGuard)
export class DevicesController {
  constructor(@Inject(PG_POOL) private readonly pool:Pool) {}

  @Get()
  @RequirePermissions('devices.manage')
  async list(@Req() req:any) {
    return (await this.pool.query(
      `select id,branch_id,name,active,last_sequence,last_seen_at,created_at from devices
       where tenant_id=$1 and ($2::uuid is null or branch_id=$2) order by created_at desc`,[req.auth.tenantId,req.auth.branchId],
    )).rows;
  }

  @Post('enroll')
  @RequirePermissions('devices.manage')
  async enroll(@Req() req:any,@Body() body:any) {
    const branchId=String(body.branchId ?? req.auth.branchId ?? '');
    const name=String(body.name ?? '').trim();
    if (!branchId || name.length<2 || name.length>120) throw new BadRequestException('اختر الفرع واكتب اسمًا واضحًا للجهاز.');
    if (req.auth.branchId && req.auth.branchId!==branchId) throw new BadRequestException('لا يمكنك تسجيل جهاز لفرع آخر.');
    const branch=await this.pool.query('select id from branches where id=$1 and tenant_id=$2 and active=true',[branchId,req.auth.tenantId]);
    if(!branch.rowCount) throw new BadRequestException('الفرع غير موجود أو موقوف.');
    const id=randomUUID(), token=randomBytes(32).toString('base64url');
    await this.pool.query('insert into devices(id,tenant_id,branch_id,name,token_hash) values($1,$2,$3,$4,$5)',
      [id,req.auth.tenantId,branchId,name,createHash('sha256').update(token).digest('hex')]);
    await this.pool.query(
      `insert into audit_log(tenant_id,branch_id,user_id,action,entity_type,entity_id,details)
       values($1,$2,$3,'device.enrolled','device',$4,$5)`,
      [req.auth.tenantId,branchId,req.auth.userId,id,JSON.stringify({name})],
    );
    return {id,branchId,name,deviceToken:token,message:'انسخ رمز الجهاز واحفظه؛ لن يظهر مرة أخرى.'};
  }

  @Delete(':id')
  @RequirePermissions('devices.manage')
  async revoke(@Req() req:any,@Param('id') id:string) {
    const result=await this.pool.query(
      `update devices set active=false where id=$1 and tenant_id=$2 and ($3::uuid is null or branch_id=$3) returning id,name,branch_id`,
      [id,req.auth.tenantId,req.auth.branchId],
    );
    if(!result.rowCount) throw new BadRequestException('الجهاز غير موجود أو خارج نطاق صلاحيتك.');
    await this.pool.query(
      `insert into audit_log(tenant_id,branch_id,user_id,action,entity_type,entity_id,details)
       values($1,$2,$3,'device.revoked','device',$4,'{}'::jsonb)`,[req.auth.tenantId,result.rows[0].branch_id,req.auth.userId,id],
    );
    return {ok:true,message:'تم إيقاف الجهاز. لن يستطيع المزامنة بعد الآن.'};
  }
}

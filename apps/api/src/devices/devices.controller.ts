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

  @Get('scales')
  @RequirePermissions('devices.manage')
  async listScales(@Req() req:any) {
    return (await this.pool.query(
      `select id,name,protocol,host,port,unit_mode,tare_kg,active,created_at,updated_at
       from scale_devices where tenant_id=$1 and ($2::uuid is null or branch_id=$2)
       order by name`, [req.auth.tenantId,req.auth.branchId],
    )).rows;
  }

  @Post('scales')
  @RequirePermissions('devices.manage')
  async createScale(@Req() req:any,@Body() body:any) {
    const branchId=String(body.branchId ?? req.auth.branchId ?? '');
    const name=String(body.name ?? '').trim();
    const protocol=String(body.protocol ?? 'tcp');
    const host=String(body.host ?? '').trim();
    const port=Number(body.port ?? 0);
    const unitMode=String(body.unitMode ?? 'kg');
    const tareKg=Number(body.tareKg ?? 0);
    if (!branchId || name.length<2 || name.length>120) throw new BadRequestException('اختر الفرع واكتب اسمًا واضحًا للميزان.');
    if (!['tcp','manual'].includes(protocol)) throw new BadRequestException('نوع اتصال الميزان غير مدعوم.');
    if (protocol==='tcp' && (!host || !Number.isInteger(port) || port<1 || port>65535)) throw new BadRequestException('عنوان الميزان ومنفذه مطلوبان لاتصال TCP.');
    if (!['kg','gram'].includes(unitMode)) throw new BadRequestException('وحدة الوزن يجب أن تكون kg أو gram.');
    if (!Number.isFinite(tareKg) || tareKg<0 || tareKg>1000) throw new BadRequestException('قيمة التاري غير صحيحة.');
    const branch=await this.pool.query('select id from branches where id=$1 and tenant_id=$2 and active=true',[branchId,req.auth.tenantId]);
    if(!branch.rowCount) throw new BadRequestException('الفرع غير موجود أو غير نشط.');
    const id=randomUUID();
    await this.pool.query(
      `insert into scale_devices(id,tenant_id,branch_id,device_id,name,protocol,host,port,unit_mode,tare_kg)
       values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [id,req.auth.tenantId,branchId,req.auth.deviceId ?? null,name,protocol,protocol==='tcp'?host:null,protocol==='tcp'?port:null,unitMode,tareKg],
    );
    await this.pool.query(
      `insert into audit_log(tenant_id,branch_id,user_id,action,entity_type,entity_id,details)
       values($1,$2,$3,'scale.configured','scale',$4,$5)`,
      [req.auth.tenantId,branchId,req.auth.userId,id,JSON.stringify({name,protocol,unitMode})],
    );
    return {id,branchId,name,protocol,host:protocol==='tcp'?host:null,port:protocol==='tcp'?port:null,unitMode,tareKg,active:true};
  }

  @Post('scales/:id/read')
  @RequirePermissions('pos.sell')
  async recordScaleRead(@Req() req:any,@Param('id') id:string,@Body() body:any) {
    const weightKg=Number(body.weightKg);
    if (!Number.isFinite(weightKg) || weightKg<0 || weightKg>10000) throw new BadRequestException('وزن الميزان خارج النطاق المسموح.');
    const scale=await this.pool.query(
      `select id,branch_id from scale_devices where id=$1 and tenant_id=$2 and active=true and ($3::uuid is null or branch_id=$3)`,
      [id,req.auth.tenantId,req.auth.branchId],
    );
    if(!scale.rowCount) throw new BadRequestException('الميزان غير موجود أو خارج نطاق الفرع.');
    await this.pool.query(
      `insert into scale_reads(tenant_id,branch_id,scale_id,device_id,weight_kg,stable,source)
       values($1,$2,$3,$4,$5,$6,$7)`,
      [req.auth.tenantId,scale.rows[0].branch_id,id,req.auth.deviceId ?? null,weightKg,body.stable===true,String(body.source??'tcp')==='manual'?'manual':'tcp'],
    );
    return {ok:true,weightKg,stable:body.stable===true};
  }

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

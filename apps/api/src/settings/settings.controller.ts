import { BadRequestException, Body, Controller, Get, Patch, Req, UseGuards } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../database/database.module';
import { SessionAuthGuard, PermissionsGuard } from '../auth/auth.guard';
import { RequirePermissions } from '../auth/permissions';
import { UpdateTaxRateDto } from './settings.dto';

@Controller('settings')
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class SettingsController {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  @Get()
  @RequirePermissions('accounting.view')
  async getSettings(@Req() req: any) {
    const result = await this.pool.query('select id,name,legal_name,tax_registration_number,eta_activity_code,currency,default_tax_rate from tenants where id=$1', [req.auth.tenantId]);
    return result.rows[0] ?? {};
  }


  @Patch('tax-profile')
  @RequirePermissions('eta.configure')
  async updateTaxProfile(@Req() req:any,@Body() body:any) {
    const legalName=String(body.legalName ?? '').trim();
    const taxNumber=String(body.taxRegistrationNumber ?? '').trim();
    const activityCode=String(body.etaActivityCode ?? '').trim();
    if(legalName.length<2 || legalName.length>200) throw new BadRequestException('الاسم القانوني مطلوب بطول مناسب.');
    if(!/^[0-9]{9}$/.test(taxNumber)) throw new BadRequestException('رقم التسجيل الضريبي المصري يجب أن يتكون من 9 أرقام. تحقق منه مع مصلحة الضرائب قبل الحفظ.');
    if(activityCode.length>40) throw new BadRequestException('كود النشاط طويل أكثر من اللازم.');
    const client=await this.pool.connect();
    try {
      await client.query('begin');
      await client.query('update tenants set legal_name=$1,tax_registration_number=$2,eta_activity_code=$3 where id=$4',[legalName,taxNumber,activityCode||null,req.auth.tenantId]);
      await client.query(`insert into audit_log(tenant_id,branch_id,user_id,action,entity_type,entity_id,details) values($1,$2,$3,'settings.tax_profile.updated','tenant',$1,$4)`,
        [req.auth.tenantId,req.auth.branchId,req.auth.userId,JSON.stringify({legalName,taxRegistrationNumberLast4:taxNumber.slice(-4),etaActivityCode:activityCode})]);
      await client.query('commit');
      return {ok:true,message:'تم حفظ بيانات الملف الضريبي. هذا لا يعني اعتماد الربط أو قبول المستندات من مصلحة الضرائب.'};
    } catch(error) { await client.query('rollback'); throw error; } finally { client.release(); }
  }

  @Patch('tax-rate')
  @RequirePermissions('settings.manage')
  async updateTaxRate(@Req() req: any, @Body() dto: UpdateTaxRateDto) {
    const rate = Math.round(dto.taxRate * 10000) / 10000;
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      const result = await client.query('update tenants set default_tax_rate=$1 where id=$2 returning default_tax_rate', [rate, req.auth.tenantId]);
      if (!result.rowCount) throw new BadRequestException('الشركة غير موجودة؛ أعد تحميل بيانات الحساب.');
      await client.query(
        `insert into audit_log(tenant_id,branch_id,user_id,action,entity_type,entity_id,details)
         values($1,$2,$3,'settings.tax_rate.updated','tenant',$1,$4)`,
        [req.auth.tenantId, req.auth.branchId, req.auth.userId, JSON.stringify({ taxRate: rate })],
      );
      await client.query('commit');
      return { ok: true, taxRate: Number(result.rows[0].default_tax_rate), message: 'تم تحديث نسبة الضريبة للشركة.' };
    } catch (error) { await client.query('rollback'); throw error; } finally { client.release(); }
  }
}

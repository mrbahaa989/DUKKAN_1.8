import {
  BadRequestException,
  Controller,
  Get,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Inject } from "@nestjs/common";
import { existsSync } from "node:fs";
import { Pool } from "pg";
import { PG_POOL } from "../database/database.module";
import { SessionAuthGuard, PermissionsGuard } from "../auth/auth.guard";
import { RequirePermissions } from "../auth/permissions";

@Controller("integrations/eta")
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class EtaController {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  @Get("status/all")
  @RequirePermissions("eta.documents.view")
  async integrationStatus(@Req() req: any) {
    const etaCertPath = process.env.ETA_ESEAL_CERT_PATH ?? "";
    const etaConfigured = Boolean(
      process.env.ETA_BASE_URL &&
        process.env.ETA_CLIENT_ID &&
        process.env.ETA_CLIENT_SECRET &&
        etaCertPath &&
        existsSync(etaCertPath),
    );
    const whatsAppConfigured = Boolean(
      process.env.META_APP_SECRET &&
        process.env.WHATSAPP_VERIFY_TOKEN &&
        process.env.WHATSAPP_ACCESS_TOKEN &&
        process.env.WHATSAPP_PHONE_NUMBER_ID,
    );
    const integrations = [
      {
        type: "eta",
        status: etaConfigured ? "configured" : "unconfigured",
        officialSubmission: false,
        details: { submissionEnabled: false, certificateLoaded: etaConfigured },
      },
      {
        type: "whatsapp",
        status: whatsAppConfigured ? "configured" : "unconfigured",
        officialSubmission: whatsAppConfigured,
        details: {
          outboundApiEnvironment: whatsAppConfigured,
          secretValuesHidden: true,
        },
      },
      {
        type: "ecommerce",
        status: "unconfigured",
        officialSubmission: false,
        details: {
          flutterApi: false,
          pwaLegacyStorefront: true,
          message: "متطلبات الربط والمتجر الموحد لم تُنفذ تلقائيًا",
        },
      },
    ];
    for (const integration of integrations) {
      await this.pool.query(
        `insert into integration_health(tenant_id,integration_type,status,details,checked_at)
         values($1,$2,$3,$4,now())
         on conflict(tenant_id,integration_type) do update set status=excluded.status,details=excluded.details,checked_at=now()`,
        [
          req.auth.tenantId,
          integration.type,
          integration.status,
          JSON.stringify(integration.details),
        ],
      );
    }
    return { checkedAt: new Date().toISOString(), integrations };
  }

  @Get("status")
  @RequirePermissions("eta.documents.view")
  async status(@Req() req: any) {
    const profile = await this.pool.query(
      "select name,legal_name,tax_registration_number,eta_activity_code,default_tax_rate from tenants where id=$1",
      [req.auth.tenantId],
    );
    const counts = await this.pool.query(
      `select status,count(*)::int as count from eta_document_queue where tenant_id=$1 group by status`,
      [req.auth.tenantId],
    );
    const certPath = process.env.ETA_ESEAL_CERT_PATH ?? "";
    const environmentConfigured = Boolean(
      process.env.ETA_BASE_URL &&
        process.env.ETA_CLIENT_ID &&
        process.env.ETA_CLIENT_SECRET &&
        certPath &&
        existsSync(certPath),
    );
    const taxProfileComplete = Boolean(
      profile.rows[0]?.legal_name &&
        profile.rows[0]?.tax_registration_number &&
        profile.rows[0]?.eta_activity_code,
    );
    return {
      taxProfile: profile.rows[0],
      queue: counts.rows,
      environmentConfigured,
      taxProfileComplete,
      integrationReady: environmentConfigured && taxProfileComplete,
      submissionEnabled: false,
      message:
        "قائمة انتظار المستندات فقط. لا يوجد إرسال أو توقيع آلي مفعّل؛ يلزم مطابقة إصدار مستند ETA الحالي، واعتماد النظام وبيانات POS/ERP وشهادة الختم، ثم تنفيذ اختبار قبول رسمي.",
    };
  }

  @Get("documents")
  @RequirePermissions("eta.documents.view")
  async documents(@Req() req: any, @Query("status") status?: string) {
    const valid = [
      "needs_configuration",
      "needs_item_codes",
      "ready_for_signing",
      "signed",
      "submitted",
      "accepted",
      "rejected",
      "failed",
    ];
    if (status && !valid.includes(status))
      throw new BadRequestException("حالة مستند ETA غير صحيحة.");
    return (
      await this.pool.query(
        `select id,internal_id,document_kind,source_document_id,status,submission_uuid,eta_uuid,eta_long_id,error_code,error_message,attempt_count,last_attempt_at,accepted_at,created_at,updated_at
       from eta_document_queue where tenant_id=$1 and ($2::uuid is null or branch_id=$2) and ($3::text is null or status=$3)
       order by created_at desc limit 300`,
        [req.auth.tenantId, req.auth.branchId, status || null],
      )
    ).rows;
  }
}

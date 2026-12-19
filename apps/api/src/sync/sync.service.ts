import { BadRequestException, ConflictException, Inject, Injectable, UnauthorizedException, HttpException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { Pool } from 'pg';
import { PG_POOL } from '../database/database.module';
import { PushDto, SyncEventDto } from './dto';
import { AuthService } from '../auth/auth.service';
import { calculateDocument, isBalanced, allocateSaleLines, calculatePurchaseReturnJournal } from '../domain/financial-rules.cjs';
import { isNextDeviceSequence } from '../domain/sync-sequence.cjs';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const money = (value: unknown) => {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || amount > 999999999999.99) throw new BadRequestException('قيمة مالية غير صحيحة.');
  return Math.round((amount + Number.EPSILON) * 100) / 100;
};
const qty = (value: unknown) => {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e9) throw new BadRequestException('الكمية يجب أن تكون أكبر من صفر.');
  return Math.round((amount + Number.EPSILON) * 1000) / 1000;
};
const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const round3 = (value: number) => Math.round((value + Number.EPSILON) * 1000) / 1000;
const percentage = (value: unknown) => {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new BadRequestException('نسبة الضريبة يجب أن تكون بين صفر و100%.');
  return n;
};
const paymentMethod = (value: unknown) => {
  const method = String(value ?? 'cash');
  if (!['cash', 'card', 'bank', 'credit'].includes(method)) throw new BadRequestException('طريقة الدفع غير مدعومة.');
  return method;
};

@Injectable()
export class SyncService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool, private readonly auth: AuthService) {}

  private async authorize(client: any, token: string, deviceId: string) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(deviceId)) {
      throw new BadRequestException('معرّف الجهاز غير صحيح.');
    }
    const result = await client.query(
      'select id,tenant_id,branch_id,last_sequence from devices where id=$1 and token_hash=$2 and active=true for update',
      [deviceId, hash(token)],
    );
    if (!result.rowCount) throw new UnauthorizedException('الجهاز غير معروف أو تم إيقافه.');
    return result.rows[0];
  }

  async push(token: string, body: PushDto) {
    const client = await this.pool.connect();
    try {
      await client.query('begin');
      const device = await this.authorize(client, token, body.deviceId);
      const accepted: string[] = [];
      const duplicates: string[] = [];
      const rejected: { eventId: string; reason: string }[] = [];
      let lastSequence = Number(device.last_sequence);
      for (const event of body.events) {
        if (event.deviceId !== body.deviceId) throw new BadRequestException('معرّف الجهاز داخل العملية لا يطابق الجهاز المسجل.');
        if (!Number.isFinite(Date.parse(event.occurredAt))) throw new BadRequestException('تاريخ العملية غير صحيح.');
        const exists = await client.query('select event_id from sync_events where event_id=$1', [event.eventId]);
        if (exists.rowCount) { duplicates.push(event.eventId); continue; }
        if (!isNextDeviceSequence(lastSequence, event.sequence)) {
          rejected.push({ eventId: event.eventId, reason: `تسلسل العمليات غير متتابع. المتوقع ${lastSequence + 1} والمستلم ${event.sequence}. أوقفنا الدفعة حتى لا تسبق عمليةٌ أخرى عمليةً معلقة.` });
          break;
        }
        await client.query('savepoint event_apply');
        try {
          const actor = await this.authorizeEventActor(client, event, device.tenant_id, device.branch_id);
          await this.applyEvent(client, device.tenant_id, device.branch_id, event);
          await client.query(
            `insert into sync_events(event_id,tenant_id,branch_id,device_id,sequence,event_type,entity_id,payload,occurred_at)
             values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [event.eventId, device.tenant_id, device.branch_id, body.deviceId, event.sequence, event.type, event.entityId, event.payload, event.occurredAt],
          );
          await client.query(
            `insert into audit_log(tenant_id,branch_id,user_id,device_id,action,entity_type,entity_id,details)
             values($1,$2,$3,$4,$5,'sync_event',$6,$7)`,
            [device.tenant_id, device.branch_id, actor.userId, body.deviceId, event.type, event.entityId, JSON.stringify({ eventId: event.eventId, sequence: event.sequence })],
          );
          await client.query('release savepoint event_apply');
          accepted.push(event.eventId);
          lastSequence = event.sequence;
          await client.query('update devices set last_seen_at=now(),last_sequence=$2 where id=$1', [body.deviceId, lastSequence]);
        } catch (error: any) {
          await client.query('rollback to savepoint event_apply');
          await client.query('release savepoint event_apply');
          const reason = error instanceof HttpException
            ? String(error.message)
            : 'تعذر تطبيق العملية؛ لم يتم ترحيل أثرها المالي أو المخزني.';
          rejected.push({ eventId: event.eventId, reason });
          // A later event may depend on this event. Do not let the device sequence skip over it.
          break;
        }
      }
      await client.query('commit');
      return { accepted, duplicates, rejected, cursor: await this.currentCursor() };
    } catch (error) { await client.query('rollback'); throw error; }
    finally { client.release(); }
  }

  private async authorizeEventActor(client: any, event: SyncEventDto, tenantId: string, branchId: string) {
    const permissionByType: Record<string, string> = {
      'sale.created': 'pos.sell', 'purchase.created': 'purchases.create', 'purchase.returned': 'purchases.return',
      'sale.returned': 'sales.return', 'inventory.adjustment': 'inventory.manage',
      'accounting.journal': 'accounting.post', 'party.payment': 'parties.payment',
    };
    const required = permissionByType[event.type];
    if (!required) throw new BadRequestException(`نوع العملية غير مدعوم: ${event.type}`);
    const permissions = [required];
    if (event.type === 'sale.created' && money(event.payload.discountAmount ?? 0) > 0) permissions.push('sales.discount');
    if (event.type === 'purchase.created' && money(event.payload.discountAmount ?? 0) > 0) permissions.push('purchases.discount');
    return this.auth.authorizeOfflineGrant(event.actorGrant, tenantId, branchId, permissions);
  }

  private treasuryCode(method: string) { return method === 'bank' ? '1010' : method === 'card' ? '1020' : '1000'; }

  private async requireAccounts(client: any, tenantId: string, codes: string[]) {
    const result = await client.query('select code from accounts where tenant_id=$1 and active=true and code=any($2::text[])', [tenantId, codes]);
    const present = new Set(result.rows.map((row: any) => row.code));
    const missing = codes.filter((code) => !present.has(code));
    if (missing.length) throw new BadRequestException(`دليل الحسابات غير مكتمل. الحسابات الناقصة: ${missing.join(', ')}`);
  }

  private async postJournal(client: any, tenantId: string, branchId: string, journalId: string, description: string, occurredAt: string, lines: { code: string; debit: number; credit: number }[]) {
    if (!lines.some((line) => line.debit > 0 || line.credit > 0)) return;
    if (!isBalanced(lines)) throw new BadRequestException('القيد الناتج غير متوازن؛ أوقفنا الترحيل لحماية الحسابات.');
    await client.query('insert into journal_entries(id,tenant_id,branch_id,description,created_at) values($1,$2,$3,$4,$5)',
      [journalId, tenantId, branchId, description, occurredAt]);
    for (const line of lines) {
      if (line.debit > 0 || line.credit > 0) {
        await client.query('insert into journal_lines(entry_id,account_code,debit,credit) values($1,$2,$3,$4)',
          [journalId, line.code, money(line.debit), money(line.credit)]);
      }
    }
  }

  private async appendPartyLedger(client: any, input: {
    tenantId: string; branchId: string; partyType: 'customer' | 'supplier'; partyId: string;
    sourceEventId: string; lineNo?: number; documentId: string; documentType: string; description: string;
    debit: number; credit: number; occurredAt: string;
  }) {
    const debit = money(input.debit), credit = money(input.credit);
    if ((debit > 0) === (credit > 0)) throw new BadRequestException('قيد دفتر الطرف يجب أن يكون مدينًا أو دائنًا فقط.');
    await client.query(
      `insert into party_ledger(tenant_id,branch_id,party_type,customer_id,supplier_id,source_event_id,line_no,document_id,document_type,description,debit,credit,occurred_at)
       values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [input.tenantId,input.branchId,input.partyType,input.partyType==='customer'?input.partyId:null,
       input.partyType==='supplier'?input.partyId:null,input.sourceEventId,input.lineNo ?? 1,input.documentId,input.documentType,
       input.description,debit,credit,input.occurredAt],
    );
  }

  private async queueEtaDocument(client: any, tenantId: string, branchId: string, documentId: string,
    documentKind: 'invoice' | 'receipt' | 'credit_note' | 'return_receipt', payload: Record<string, unknown>) {
    const profile = await client.query(
      `select name,legal_name,tax_registration_number,eta_activity_code from tenants where id=$1`,[tenantId],
    );
    const seller = profile.rows[0] ?? {};
    const lines = Array.isArray(payload.items) ? payload.items as any[] : [];
    const allItemsCoded = lines.length > 0 && lines.every((line) => Boolean(line.etaItemCode && line.etaItemCodeType && line.taxCategoryCode));
    const certPath = process.env.ETA_ESEAL_CERT_PATH ?? '';
    const certificateAvailable = Boolean(certPath && existsSync(certPath));
    const configured = Boolean(seller.legal_name && seller.tax_registration_number && seller.eta_activity_code &&
      process.env.ETA_BASE_URL && process.env.ETA_CLIENT_ID && process.env.ETA_CLIENT_SECRET && certificateAvailable);
    const status = !configured ? 'needs_configuration' : !allItemsCoded ? 'needs_item_codes' : 'ready_for_signing';
    const internalPayload = {
      internalId: documentId, documentKind, issuedAt: payload.issuedAt,
      seller: { name: seller.legal_name || seller.name, taxRegistrationNumber: seller.tax_registration_number, activityCode: seller.eta_activity_code },
      buyer: payload.buyer ?? null, currency: 'EGP', items: lines,
      subtotal: payload.subtotal, discountAmount: payload.discountAmount, taxAmount: payload.taxAmount, total: payload.total,
      integrationStatus: status,
    };
    await client.query(
      `insert into eta_document_queue(tenant_id,branch_id,internal_id,document_kind,source_document_id,status,payload)
       values($1,$2,$3,$4,$5,$6,$7::jsonb) on conflict(tenant_id,document_kind,source_document_id) do nothing`,
      [tenantId,branchId,documentId,documentKind,documentId,status,JSON.stringify(internalPayload)],
    );
  }

  private async branchStock(client: any, tenantId: string, branchId: string, productId: string) {
    const result = await client.query(
      `select p.id,p.name,p.active,p.eta_item_code,p.eta_item_code_type,p.tax_category_code,b.stock,b.avg_cost,b.initialized
       from products p join branch_product_stock b on b.product_id=p.id and b.tenant_id=p.tenant_id
       where p.id=$1 and p.tenant_id=$2 and b.branch_id=$3 for update of p,b`,
      [productId, tenantId, branchId],
    );
    if (!result.rowCount) throw new BadRequestException('الصنف غير مسجل لهذا الفرع. راجع تهيئة المخزون.');
    if (!result.rows[0].active) throw new BadRequestException('هذا الصنف موقوف ولا يمكن استخدامه في حركة جديدة.');
    if (!result.rows[0].initialized) throw new ConflictException(`رصيد أول المدة للصنف ${result.rows[0].name} غير مضبوط لهذا الفرع.`);
    return result.rows[0];
  }

  private async refreshTenantStock(client: any, tenantId: string, productId: string) {
    await client.query(
      `update products p set stock=(select coalesce(sum(b.stock),0) from branch_product_stock b
        where b.tenant_id=$1 and b.product_id=$2 and b.initialized=true),updated_at=now()
       where p.id=$2 and p.tenant_id=$1`, [tenantId, productId],
    );
  }


  private async applyEvent(client: any, tenantId: string, branchId: string, event: SyncEventDto) {
    const payload = event.payload;
    if (event.type === 'inventory.adjustment') {
      const productId = String(payload.productId ?? '');
      const rawDelta = Number(payload.delta);
      const delta = Number.isFinite(rawDelta) ? round3(rawDelta) : Number.NaN;
      if (!productId || !Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 1e9) throw new BadRequestException('بيانات تسوية المخزون غير صحيحة؛ استخدم كمية حتى 3 خانات عشرية.');
      const stock = await this.branchStock(client, tenantId, branchId, productId);
      const next = Number(stock.stock) + delta;
      if (next < 0) throw new ConflictException(`الرصيد لا يسمح بهذه التسوية للصنف ${stock.name}.`);
      await client.query('update branch_product_stock set stock=$1,updated_at=now() where branch_id=$2 and product_id=$3', [next, branchId, productId]);
      await this.refreshTenantStock(client, tenantId, productId);
      await client.query(
        `insert into inventory_movements(id,tenant_id,branch_id,product_id,kind,quantity,reference_id,device_id)
         values($1,$2,$3,$4,'adjustment',$5,$6,$7)`,
        [event.eventId, tenantId, branchId, productId, delta, event.entityId, event.deviceId],
      );
      const adjustmentValue = money(Math.abs(delta) * Number(stock.avg_cost));
      if (adjustmentValue > 0) {
        await this.requireAccounts(client, tenantId, ['1200', ...(delta > 0 ? ['4300'] : ['5200'])]);
        const lines = delta > 0
          ? [{ code: '1200', debit: adjustmentValue, credit: 0 }, { code: '4300', debit: 0, credit: adjustmentValue }]
          : [{ code: '5200', debit: adjustmentValue, credit: 0 }, { code: '1200', debit: 0, credit: adjustmentValue }];
        await this.postJournal(client, tenantId, branchId, event.entityId, `قيد آلي لتسوية مخزون ${stock.name}`, event.occurredAt, lines);
      }
      return;
    }

    if (event.type === 'sale.created') {
      if (!Array.isArray(payload.items) || payload.items.length === 0 || payload.items.length > 500) throw new BadRequestException('الفاتورة لا تحتوي على أصناف صحيحة.');
      const lines: any[] = [];
      let subtotal = 0;
      const requested = new Map<string, number>();
      const stocks = new Map<string, any>();
      for (const item of payload.items as any[]) {
        const productId = String(item.productId ?? '');
        const quantity = qty(item.quantity);
        const unitPrice = money(item.unitPrice);
        if (!productId) throw new BadRequestException('هناك صنف دون معرّف صحيح.');
        const stock = stocks.get(productId) ?? await this.branchStock(client, tenantId, branchId, productId);
        stocks.set(productId, stock);
        requested.set(productId, (requested.get(productId) ?? 0) + quantity);
        subtotal += quantity * unitPrice;
        lines.push({ productId, quantity, unitPrice, unitCost: money(stock.avg_cost), name: stock.name, etaItemCode: stock.eta_item_code, etaItemCodeType: stock.eta_item_code_type, taxCategoryCode: stock.tax_category_code });
      }
      subtotal = money(subtotal);
      for (const [productId, requestedQty] of requested) {
        const stock = stocks.get(productId);
        if (Number(stock.stock) + 1e-9 < requestedQty) throw new ConflictException(`المخزون غير كافٍ للصنف ${stock.name}. المتاح ${stock.stock} والمطلوب ${requestedQty}.`);
      }
      const taxSetting = await client.query('select default_tax_rate from tenants where id=$1', [tenantId]);
      const configuredTaxRate = Number(taxSetting.rows[0]?.default_tax_rate ?? 0);
      if (payload.taxRate !== undefined && Math.abs(percentage(payload.taxRate) - configuredTaxRate) > 0.0001) throw new BadRequestException('نسبة الضريبة المرسلة لا تطابق إعدادات الشركة.');
      const doc = calculateDocument(subtotal, payload.discountAmount, configuredTaxRate, payload.taxAmount, payload.total);
      const allocatedLines = allocateSaleLines(lines, doc);
      const paid = money(payload.paid ?? doc.total);
      if (paid > doc.total) throw new BadRequestException('المبلغ المدفوع أكبر من إجمالي الفاتورة. راجع المبلغ أو سجّل المرتجع/الرصيد بطريقة صحيحة.');
      const method = paymentMethod(payload.paymentMethod);
      await this.requireAccounts(client, tenantId, ['1000','1010','1020','1100','1200','4000','4100','5000','2100']);
      if (method === 'credit' && paid > 0) throw new BadRequestException('طريقة الدفع آجل؛ لا تسجل مبلغًا مدفوعًا معها. استخدم نقدي/بطاقة/بنك للمدفوع.');
      const customerId = payload.customerId ? String(payload.customerId) : null;
      if (round2(doc.total - paid) > 0.01 && !customerId) throw new BadRequestException('الفاتورة بها مبلغ متبقٍ؛ اختر العميل حتى يظهر المبلغ في كشف حسابه ولا يبقى دينًا غير منسوب.');
      let customer: any = null;
      if (customerId) {
        const customerResult = await client.query('select id,name,tax_registration_number,customer_type from customers where id=$1 and tenant_id=$2 and active=true', [customerId,tenantId]);
        if (!customerResult.rowCount) throw new BadRequestException('العميل المحدد غير موجود أو موقوف.');
        customer = customerResult.rows[0];
      }
      await client.query(
        `insert into sales(id,tenant_id,branch_id,device_id,subtotal,discount_amount,tax_rate,tax_amount,total,paid,payment_method,created_at,customer_id)
         values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [event.entityId, tenantId, branchId, event.deviceId, doc.subtotal, doc.discount, doc.taxRate, doc.tax, doc.total, paid, method, event.occurredAt, customerId],
      );
      let costOfGoods = 0;
      for (const line of allocatedLines) {
        costOfGoods += line.costAmount;
        await client.query('insert into sale_items(sale_id,product_id,quantity,unit_price,unit_cost,net_amount,tax_amount,cost_amount) values($1,$2,$3,$4,$5,$6,$7,$8)',
          [event.entityId, line.productId, line.quantity, line.unitPrice, line.unitCost, line.netAmount, line.taxAmount, line.costAmount]);
        await client.query('update branch_product_stock set stock=stock-$1,updated_at=now() where branch_id=$2 and product_id=$3',
          [line.quantity, branchId, line.productId]);
        await client.query(
          `insert into inventory_movements(id,tenant_id,branch_id,product_id,kind,quantity,reference_id,device_id)
           values(gen_random_uuid(),$1,$2,$3,'sale',$4,$5,$6)`,
          [tenantId, branchId, line.productId, -line.quantity, event.entityId, event.deviceId],
        );
      }
      for (const productId of requested.keys()) await this.refreshTenantStock(client, tenantId, productId);
      const due = round2(doc.total - paid);
      const cost = money(costOfGoods);
      const journal = [
        ...(paid > 0 ? [{ code: this.treasuryCode(method), debit: paid, credit: 0 }] : []),
        ...(due > 0 ? [{ code: '1100', debit: due, credit: 0 }] : []),
        { code: '4100', debit: doc.discount, credit: 0 },
        { code: '4000', debit: 0, credit: doc.subtotal },
        ...(doc.tax > 0 ? [{ code: '2100', debit: 0, credit: doc.tax }] : []),
        ...(cost > 0 ? [{ code: '5000', debit: cost, credit: 0 }, { code: '1200', debit: 0, credit: cost }] : []),
      ];
      await this.postJournal(client, tenantId, branchId, event.entityId, `قيد آلي لفاتورة بيع ${event.entityId}`, event.occurredAt, journal);
      if (customerId) {
        await this.appendPartyLedger(client, {
          tenantId,branchId,partyType:'customer',partyId:customerId,sourceEventId:event.eventId,lineNo:1,documentId:event.entityId,
          documentType:'sale',description:`فاتورة بيع ${event.entityId}`,debit:doc.total,credit:0,occurredAt:event.occurredAt,
        });
        if (paid > 0) await this.appendPartyLedger(client, {
          tenantId,branchId,partyType:'customer',partyId:customerId,sourceEventId:event.eventId,lineNo:2,documentId:event.entityId,
          documentType:'customer_receipt',description:`تحصيل عند إصدار فاتورة ${event.entityId}`,debit:0,credit:paid,occurredAt:event.occurredAt,
        });
      }
      await this.queueEtaDocument(client,tenantId,branchId,event.entityId,customer?.customer_type==='business'?'invoice':'receipt',{
        issuedAt:event.occurredAt, buyer:customer ? { name:customer.name, taxRegistrationNumber:customer.tax_registration_number, type:customer.customer_type } : null,
        items:allocatedLines.map((line:any)=>({productId:line.productId,quantity:line.quantity,unitPrice:line.unitPrice,netAmount:line.netAmount,taxAmount:line.taxAmount,etaItemCode:line.etaItemCode,etaItemCodeType:line.etaItemCodeType,taxCategoryCode:line.taxCategoryCode})),
        subtotal:doc.subtotal,discountAmount:doc.discount,taxAmount:doc.tax,total:doc.total,
      });
      return;
    }

    if (event.type === 'purchase.created') {
      if (!Array.isArray(payload.items) || payload.items.length === 0 || payload.items.length > 500) throw new BadRequestException('فاتورة المشتريات لا تحتوي على أصناف صحيحة.');
      const lines: any[] = [];
      let subtotal = 0;
      const stocks = new Map<string, any>();
      for (const item of payload.items as any[]) {
        const productId = String(item.productId ?? '');
        const quantity = qty(item.quantity);
        const unitCost = money(item.unitCost);
        if (unitCost > 9999999999.99) throw new BadRequestException('تكلفة الوحدة تتجاوز الحد المدعوم لتكلفة المخزون.');
        if (!productId) throw new BadRequestException('يوجد صنف غير محدد في فاتورة المشتريات.');
        const stock = stocks.get(productId) ?? await this.branchStock(client, tenantId, branchId, productId);
        stocks.set(productId, stock);
        subtotal += quantity * unitCost;
        lines.push({ productId, quantity, unitCost, stock });
      }
      subtotal = money(subtotal);
      const taxSetting = await client.query('select default_tax_rate from tenants where id=$1', [tenantId]);
      const configuredTaxRate = Number(taxSetting.rows[0]?.default_tax_rate ?? 0);
      if (payload.taxRate !== undefined && Math.abs(percentage(payload.taxRate) - configuredTaxRate) > 0.0001) throw new BadRequestException('نسبة الضريبة المرسلة لا تطابق إعدادات الشركة.');
      const doc = calculateDocument(subtotal, payload.discountAmount, configuredTaxRate, payload.taxAmount, payload.total);
      const paid = money(payload.paid ?? 0);
      if (paid > doc.total) throw new BadRequestException('المدفوع للمورد أكبر من إجمالي الفاتورة.');
      const method = paymentMethod(payload.paymentMethod);
      const supplierId = payload.supplierId ? String(payload.supplierId) : null;
      if (round2(doc.total - paid) > 0.01 && !supplierId) throw new BadRequestException('فاتورة المشتريات بها مبلغ متبقٍ؛ اختر المورد حتى يظهر المبلغ في كشف حسابه.');
      if (supplierId) {
        const supplier = await client.query('select id from suppliers where id=$1 and tenant_id=$2 and active=true', [supplierId, tenantId]);
        if (!supplier.rowCount) throw new BadRequestException('المورد المحدد غير موجود أو موقوف.');
      }
      await this.requireAccounts(client, tenantId, ['1000','1010','1020','1200','1300','2000']);
      if (method === 'credit' && paid > 0) throw new BadRequestException('طريقة الدفع آجل؛ لا تسجل مبلغًا مدفوعًا معها.');
      await client.query(
        `insert into purchases(id,tenant_id,branch_id,device_id,supplier_id,subtotal,discount_amount,tax_rate,tax_amount,total,paid,payment_method,created_at)
         values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [event.entityId, tenantId, branchId, event.deviceId, supplierId, doc.subtotal, doc.discount, doc.taxRate, doc.tax, doc.total, paid, method, event.occurredAt],
      );
      const nextStocks = new Map<string, { stock: number; avgCost: number }>();
      const allocations = allocateSaleLines(lines.map((line) => ({
        productId: line.productId, quantity: line.quantity, unitPrice: line.unitCost, unitCost: line.unitCost,
      })), doc);
      for (let index = 0; index < lines.length; index++) {
        const line = lines[index];
        const allocation = allocations[index];
        const current = nextStocks.get(line.productId) ?? { stock: Number(line.stock.stock), avgCost: Number(line.stock.avg_cost) };
        const nextStock = current.stock + line.quantity;
        const effectiveUnitCost = Math.round((allocation.netAmount / line.quantity + Number.EPSILON) * 10000) / 10000;
        const nextCost = nextStock > 0 ? Math.round((((current.stock * current.avgCost) + (line.quantity * effectiveUnitCost)) / nextStock + Number.EPSILON) * 10000) / 10000 : effectiveUnitCost;
        nextStocks.set(line.productId, { stock: nextStock, avgCost: nextCost });
        await client.query('insert into purchase_items(purchase_id,product_id,quantity,unit_cost,net_amount,tax_amount) values($1,$2,$3,$4,$5,$6)',
          [event.entityId, line.productId, line.quantity, line.unitCost, allocation.netAmount, allocation.taxAmount]);
        await client.query(
          `insert into inventory_movements(id,tenant_id,branch_id,product_id,kind,quantity,reference_id,device_id)
           values(gen_random_uuid(),$1,$2,$3,'purchase',$4,$5,$6)`,
          [tenantId, branchId, line.productId, line.quantity, event.entityId, event.deviceId],
        );
      }
      for (const [productId, state] of nextStocks) {
        await client.query('update branch_product_stock set stock=$1,avg_cost=$2,updated_at=now() where branch_id=$3 and product_id=$4',
          [state.stock, state.avgCost, branchId, productId]);
        await this.refreshTenantStock(client, tenantId, productId);
      }
      const due = round2(doc.total - paid);
      const journal = [
        { code: '1200', debit: round2(doc.subtotal - doc.discount), credit: 0 },
        ...(doc.tax > 0 ? [{ code: '1300', debit: doc.tax, credit: 0 }] : []),
        ...(paid > 0 ? [{ code: this.treasuryCode(method), debit: 0, credit: paid }] : []),
        ...(due > 0 ? [{ code: '2000', debit: 0, credit: due }] : []),
      ];
      await this.postJournal(client, tenantId, branchId, event.entityId, `قيد آلي لفاتورة مشتريات ${event.entityId}`, event.occurredAt, journal);
      if (supplierId) {
        await this.appendPartyLedger(client, {
          tenantId,branchId,partyType:'supplier',partyId:supplierId,sourceEventId:event.eventId,lineNo:1,documentId:event.entityId,
          documentType:'purchase',description:`فاتورة مشتريات ${event.entityId}`,debit:0,credit:doc.total,occurredAt:event.occurredAt,
        });
        if (paid > 0) await this.appendPartyLedger(client, {
          tenantId,branchId,partyType:'supplier',partyId:supplierId,sourceEventId:event.eventId,lineNo:2,documentId:event.entityId,
          documentType:'supplier_payment',description:`سداد عند تسجيل فاتورة مشتريات ${event.entityId}`,debit:paid,credit:0,occurredAt:event.occurredAt,
        });
      }
      return;
    }

    if (event.type === 'purchase.returned') {
      const purchaseId = String(payload.purchaseId ?? '');
      if (!purchaseId || !Array.isArray(payload.items) || payload.items.length === 0 || payload.items.length > 500) throw new BadRequestException('بيانات مرتجع المشتريات غير مكتملة.');
      const purchaseResult = await client.query(
        'select * from purchases where id=$1 and tenant_id=$2 and branch_id=$3 for update',
        [purchaseId, tenantId, branchId],
      );
      if (!purchaseResult.rowCount) throw new BadRequestException('فاتورة المشتريات غير موجودة في هذا الفرع.');
      const returnLines: any[] = [];
      let returnSubtotal = 0, returnTax = 0;
      const quantities = new Map<string, number>();
      for (const item of payload.items as any[]) {
        const requested = qty(item.quantity);
        let targets: any[] = [];
        if (item.purchaseItemId !== undefined) {
          const itemId = Number(item.purchaseItemId);
          if (!Number.isSafeInteger(itemId) || itemId <= 0) throw new BadRequestException('معرّف صنف المشتريات المرتجع غير صحيح.');
          const selected = await client.query('select * from purchase_items where id=$1 and purchase_id=$2 for update', [itemId, purchaseId]);
          if (!selected.rowCount) throw new BadRequestException('الصنف غير موجود في فاتورة المشتريات الأصلية.');
          targets = selected.rows;
        } else {
          const productId = String(item.productId ?? '');
          if (!productId) throw new BadRequestException('حدد صنف المشتريات المرتجع.');
          const selected = await client.query(
            'select * from purchase_items where purchase_id=$1 and product_id=$2 and returned_quantity<quantity order by id for update',
            [purchaseId, productId],
          );
          if (!selected.rowCount) throw new ConflictException(`لا توجد كمية متبقية للمرتجع من الصنف ${productId}.`);
          targets = selected.rows;
        }
        let remaining = requested;
        for (const original of targets) {
          if (remaining <= 1e-9) break;
          const available = Number(original.quantity) - Number(original.returned_quantity);
          if (available <= 1e-9) continue;
          const allocated = Math.min(remaining, available);
          const netRemaining = Math.max(0, Number(original.net_amount) - Number(original.returned_net_amount));
          const taxRemaining = Math.max(0, Number(original.tax_amount) - Number(original.returned_tax_amount));
          const finalQuantity = allocated >= available - 1e-9;
          const net = finalQuantity ? netRemaining : round2(netRemaining * allocated / available);
          const tax = finalQuantity ? taxRemaining : round2(taxRemaining * allocated / available);
          returnSubtotal += net;
          returnTax += tax;
          returnLines.push({ purchaseItemId: Number(original.id), productId: original.product_id, quantity: allocated, net, tax });
          quantities.set(original.product_id, (quantities.get(original.product_id) ?? 0) + allocated);
          await client.query(
            `update purchase_items set returned_quantity=returned_quantity+$1,returned_net_amount=returned_net_amount+$2,
             returned_tax_amount=returned_tax_amount+$3 where id=$4`,
            [allocated, net, tax, original.id],
          );
          remaining = round3(remaining - allocated);
        }
        if (remaining > 1e-9) throw new ConflictException('الكمية المطلوبة للمرتجع أكبر من الكمية المشتراة والمتبقية في الفاتورة.');
      }
      returnSubtotal = money(returnSubtotal);
      returnTax = money(returnTax);
      const total = round2(returnSubtotal + returnTax);
      if (payload.total !== undefined && Math.abs(money(payload.total) - total) > 0.03) throw new BadRequestException('إجمالي مرتجع المشتريات لا يطابق الكميات والخصم والضريبة الأصلية.');
      const refundMethod = String(payload.refundMethod ?? 'credit');
      if (!['cash', 'credit'].includes(refundMethod)) throw new BadRequestException('طريقة تسوية مرتجع المورد يجب أن تكون نقدًا أو خصمًا من رصيده.');
      await this.requireAccounts(client, tenantId, ['1000','1200','1300','2000','4400','5300']);
      let carryingValue = 0;
      const returnStockLines: any[] = [];
      for (const [productId, quantity] of quantities) {
        const stock = await this.branchStock(client, tenantId, branchId, productId);
        if (Number(stock.stock) + 1e-9 < quantity) throw new ConflictException(`لا يمكن إرجاع الصنف ${stock.name} للمورد؛ الرصيد الحالي ${stock.stock} أقل من الكمية المرتجعة ${quantity}.`);
        const averageCost = Number(stock.avg_cost);
        const carryingCost = money(quantity * averageCost);
        carryingValue += carryingCost;
        returnStockLines.push({ productId, quantity, carryingCost });
        await client.query('update branch_product_stock set stock=stock-$1,updated_at=now() where branch_id=$2 and product_id=$3', [quantity, branchId, productId]);
        await this.refreshTenantStock(client, tenantId, productId);
      }
      carryingValue = money(carryingValue);
      await client.query(
        `insert into purchase_returns(id,tenant_id,branch_id,device_id,purchase_id,subtotal,tax_amount,total,refund_method,created_at)
         values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [event.entityId, tenantId, branchId, event.deviceId, purchaseId, returnSubtotal, returnTax, total, refundMethod, event.occurredAt],
      );
      const originalReturnQty = new Map(quantities);
      const remainingReturnQty = new Map(quantities);
      const remainingCarryingValue = new Map(returnStockLines.map((line) => [line.productId, line.carryingCost]));
      for (const line of returnLines) {
        const remainingQty = Number(remainingReturnQty.get(line.productId) ?? 0);
        const remainingValue = Number(remainingCarryingValue.get(line.productId) ?? 0);
        const finalProductLine = line.quantity >= remainingQty - 1e-9;
        const lineCarryingCost = finalProductLine
          ? remainingValue
          : money(Number(returnStockLines.find((stockLine) => stockLine.productId === line.productId)?.carryingCost ?? 0)
              * line.quantity / Number(originalReturnQty.get(line.productId) ?? line.quantity));
        remainingReturnQty.set(line.productId, round3(remainingQty - line.quantity));
        remainingCarryingValue.set(line.productId, money(remainingValue - lineCarryingCost));
        await client.query(
          'insert into purchase_return_items(return_id,purchase_item_id,product_id,quantity,subtotal,tax_amount,carrying_cost) values($1,$2,$3,$4,$5,$6,$7)',
          [event.entityId, line.purchaseItemId, line.productId, line.quantity, line.net, line.tax, lineCarryingCost],
        );
      }
      for (const line of returnStockLines) {
        await client.query(
          `insert into inventory_movements(id,tenant_id,branch_id,product_id,kind,quantity,reference_id,device_id)
           values(gen_random_uuid(),$1,$2,$3,'purchase_return',$4,$5,$6)`,
          [tenantId, branchId, line.productId, -line.quantity, event.entityId, event.deviceId],
        );
      }
      const returnAccounting = calculatePurchaseReturnJournal({
        netAmount: returnSubtotal, taxAmount: returnTax, carryingValue, refundMethod: refundMethod as 'cash' | 'credit',
      });
      await this.postJournal(client, tenantId, branchId, event.entityId, `قيد آلي لمرتجع مشتريات ${purchaseId}`, event.occurredAt, returnAccounting.lines);
      if (purchaseResult.rows[0].supplier_id && total > 0) {
        await this.appendPartyLedger(client, {
          tenantId,branchId,partyType:'supplier',partyId:purchaseResult.rows[0].supplier_id,sourceEventId:event.eventId,lineNo:1,
          documentId:event.entityId,documentType:'purchase_return',description:`مرتجع مشتريات من المورد ${purchaseId}`,
          debit:total,credit:0,occurredAt:event.occurredAt,
        });
        if (refundMethod === 'cash') await this.appendPartyLedger(client, {
          tenantId,branchId,partyType:'supplier',partyId:purchaseResult.rows[0].supplier_id,sourceEventId:event.eventId,lineNo:2,
          documentId:event.entityId,documentType:'supplier_refund_received',description:`استلام قيمة مرتجع مشتريات نقدًا ${purchaseId}`,
          debit:0,credit:total,occurredAt:event.occurredAt,
        });
      }
      return;
    }

    if (event.type === 'sale.returned') {
      const saleId = String(payload.saleId ?? '');
      if (!saleId || !Array.isArray(payload.items) || payload.items.length === 0 || payload.items.length > 500) throw new BadRequestException('بيانات مرتجع المبيعات غير مكتملة.');
      const saleResult = await client.query(
        `select s.*,c.customer_type from sales s left join customers c on c.id=s.customer_id and c.tenant_id=s.tenant_id
         where s.id=$1 and s.tenant_id=$2 and s.branch_id=$3 for update of s`, [saleId, tenantId, branchId],
      );
      if (!saleResult.rowCount) throw new BadRequestException('فاتورة البيع غير موجودة في هذا الفرع.');
      const sale = saleResult.rows[0];
      const returnLines: any[] = [];
      let returnSubtotal = 0, returnTax = 0, returnCost = 0;
      const discountRatio = Number(sale.subtotal) > 0 ? Number(sale.discount_amount) / Number(sale.subtotal) : 0;
      const taxBase = Number(sale.subtotal) - Number(sale.discount_amount);
      const taxRatio = taxBase > 0 ? Number(sale.tax_amount) / taxBase : 0;
      const aggregated = new Map<string, number>();
      const aggregatedCost = new Map<string, number>();
      for (const item of payload.items as any[]) {
        const quantity = qty(item.quantity);
        let targets: any[] = [];
        if (item.saleItemId !== undefined) {
          const saleItemId = Number(item.saleItemId);
          if (!Number.isSafeInteger(saleItemId) || saleItemId <= 0) throw new BadRequestException('معرّف صنف الفاتورة المرتجع غير صحيح.');
          const selected = await client.query('select * from sale_items where id=$1 and sale_id=$2 for update', [saleItemId, saleId]);
          if (!selected.rowCount) throw new BadRequestException('الصنف غير موجود في فاتورة البيع الأصلية.');
          targets = selected.rows;
        } else {
          const productId = String(item.productId ?? '');
          if (!productId) throw new BadRequestException('حدد صنف الفاتورة أو الصنف المرتجع.');
          const selected = await client.query(
            'select * from sale_items where sale_id=$1 and product_id=$2 and returned_quantity<quantity order by id for update',
            [saleId, productId],
          );
          if (!selected.rowCount) throw new ConflictException(`لا توجد كمية متبقية للمرتجع من الصنف ${productId}.`);
          targets = selected.rows;
        }
        let remaining = quantity;
        for (const original of targets) {
          if (remaining <= 1e-9) break;
          const available = Number(original.quantity) - Number(original.returned_quantity);
          if (available <= 1e-9) continue;
          const allocated = Math.min(remaining, available);
          const remainingNet = Math.max(0, Number(original.net_amount) - Number(original.returned_subtotal));
          const remainingTax = Math.max(0, Number(original.tax_amount) - Number(original.returned_tax_amount));
          const remainingCost = Math.max(0, Number(original.cost_amount) - Number(original.returned_cost_amount));
          const isFinalQuantity = allocated >= available - 1e-9;
          const net = isFinalQuantity ? remainingNet : round2(remainingNet * allocated / available);
          const tax = isFinalQuantity ? remainingTax : round2(remainingTax * allocated / available);
          const cost = isFinalQuantity ? remainingCost : round2(remainingCost * allocated / available);
          returnSubtotal += net; returnTax += tax; returnCost += cost;
          returnLines.push({ saleItemId: Number(original.id), productId: original.product_id, quantity: allocated, net, tax, cost });
          aggregated.set(original.product_id, (aggregated.get(original.product_id) ?? 0) + allocated);
          aggregatedCost.set(original.product_id, (aggregatedCost.get(original.product_id) ?? 0) + cost);
          await client.query(
            `update sale_items set returned_quantity=returned_quantity+$1,returned_subtotal=returned_subtotal+$2,
             returned_tax_amount=returned_tax_amount+$3,returned_cost_amount=returned_cost_amount+$4 where id=$5`,
            [allocated, net, tax, cost, original.id],
          );
          remaining = round3(remaining - allocated);
        }
        if (remaining > 1e-9) throw new ConflictException('الكمية المطلوبة للمرتجع أكبر من الكمية المباعة والمتبقية في الفاتورة.');
      }
      returnSubtotal = money(returnSubtotal); returnTax = money(returnTax); returnCost = money(returnCost);
      const total = round2(returnSubtotal + returnTax);
      if (payload.total !== undefined && Math.abs(money(payload.total) - total) > 0.03) throw new BadRequestException('إجمالي المرتجع لا يطابق الكميات والخصم والضريبة الأصلية.');
      const refundMethod = String(payload.refundMethod ?? 'cash');
      if (!['cash', 'credit'].includes(refundMethod)) throw new BadRequestException('طريقة رد قيمة المرتجع يجب أن تكون نقدًا أو رصيدًا على العميل.');
      await this.requireAccounts(client, tenantId, ['1000','1200','2100','2200','4200','5000']);
      for (const [productId, quantity] of aggregated) {
        const stock = await this.branchStock(client, tenantId, branchId, productId);
        const nextStock = Number(stock.stock) + quantity;
        const returnedCost = Number(aggregatedCost.get(productId) ?? 0);
        const nextAverageCost = nextStock > 0
          ? Math.round(((Number(stock.stock) * Number(stock.avg_cost) + returnedCost) / nextStock + Number.EPSILON) * 10000) / 10000
          : Number(stock.avg_cost);
        await client.query('update branch_product_stock set stock=$1,avg_cost=$2,updated_at=now() where branch_id=$3 and product_id=$4', [nextStock, nextAverageCost, branchId, productId]);
        await this.refreshTenantStock(client, tenantId, productId);
      }
      await client.query(
        `insert into sales_returns(id,tenant_id,branch_id,device_id,sale_id,subtotal,tax_amount,total,refund_method,created_at)
         values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [event.entityId, tenantId, branchId, event.deviceId, saleId, returnSubtotal, returnTax, total, refundMethod, event.occurredAt],
      );
      for (const line of returnLines) {
        await client.query('insert into sale_return_items(return_id,sale_item_id,product_id,quantity,subtotal,tax_amount,cost_amount) values($1,$2,$3,$4,$5,$6,$7)',
          [event.entityId, line.saleItemId, line.productId, line.quantity, line.net, line.tax, line.cost]);
        await client.query(
          `insert into inventory_movements(id,tenant_id,branch_id,product_id,kind,quantity,reference_id,device_id)
           values(gen_random_uuid(),$1,$2,$3,'sale_return',$4,$5,$6)`,
          [tenantId, branchId, line.productId, line.quantity, event.entityId, event.deviceId],
        );
      }
      const journal = [
        ...(returnSubtotal > 0 ? [{ code: '4200', debit: returnSubtotal, credit: 0 }] : []),
        ...(returnTax > 0 ? [{ code: '2100', debit: returnTax, credit: 0 }] : []),
        { code: refundMethod === 'cash' ? '1000' : '2200', debit: 0, credit: total },
        ...(returnCost > 0 ? [{ code: '1200', debit: returnCost, credit: 0 }, { code: '5000', debit: 0, credit: returnCost }] : []),
      ];
      await this.postJournal(client, tenantId, branchId, event.entityId, `قيد آلي لمرتجع فاتورة ${saleId}`, event.occurredAt, journal);
      if (sale.customer_id && total > 0) {
        await this.appendPartyLedger(client, {
          tenantId,branchId,partyType:'customer',partyId:sale.customer_id,sourceEventId:event.eventId,lineNo:1,documentId:event.entityId,
          documentType:'sale_return',description:`مرتجع فاتورة بيع ${saleId}`,debit:0,credit:total,occurredAt:event.occurredAt,
        });
        if (refundMethod === 'cash') await this.appendPartyLedger(client, {
          tenantId,branchId,partyType:'customer',partyId:sale.customer_id,sourceEventId:event.eventId,lineNo:2,documentId:event.entityId,
          documentType:'customer_refund_cash',description:`رد نقدي للعميل عن مرتجع فاتورة ${saleId}`,debit:total,credit:0,occurredAt:event.occurredAt,
        });
      }
      const returnEtaLines = [];
      for (const line of returnLines) {
        const productCode = await client.query('select eta_item_code,eta_item_code_type,tax_category_code from products where id=$1 and tenant_id=$2',[line.productId,tenantId]);
        returnEtaLines.push({productId:line.productId,quantity:line.quantity,netAmount:line.net,taxAmount:line.tax,
          etaItemCode:productCode.rows[0]?.eta_item_code,etaItemCodeType:productCode.rows[0]?.eta_item_code_type,
          taxCategoryCode:productCode.rows[0]?.tax_category_code});
      }
      await this.queueEtaDocument(client,tenantId,branchId,event.entityId,
        sale.customer_type === 'business' || sale.customer_type === 'government' ? 'credit_note' : 'return_receipt',{
        issuedAt:event.occurredAt,originalDocumentId:saleId,subtotal:returnSubtotal,taxAmount:returnTax,total,items:returnEtaLines,
      });
      return;
    }

    if (event.type === 'party.payment') {
      const partyType = String(payload.partyType ?? '');
      const partyId = String(payload.partyId ?? '');
      const amount = money(payload.amount);
      const method = paymentMethod(payload.paymentMethod);
      if (!['customer','supplier'].includes(partyType) || !partyId || amount <= 0 || method === 'credit') {
        throw new BadRequestException('بيانات التحصيل أو السداد غير صحيحة. اختر عميلًا أو موردًا وطريقة نقدية/بنك/بطاقة.');
      }
      const customer = partyType === 'customer';
      const table = customer ? 'customers' : 'suppliers';
      const party = await client.query(`select id,name from ${table} where id=$1 and tenant_id=$2 and active=true for update`,[partyId,tenantId]);
      if (!party.rowCount) throw new BadRequestException(customer ? 'العميل غير موجود أو موقوف.' : 'المورد غير موجود أو موقوف.');
      const sum = await client.query(
        `select coalesce(sum(debit-credit),0)::numeric(14,2) as balance from party_ledger
         where tenant_id=$1 and branch_id=$2 and party_type=$3 and ${customer?'customer_id':'supplier_id'}=$4`,
        [tenantId,branchId,partyType,partyId],
      );
      const signedBalance = Number(sum.rows[0].balance);
      const positiveBalance = customer ? signedBalance : -signedBalance;
      if (amount > positiveBalance + 0.01) throw new ConflictException(`المبلغ أكبر من الرصيد المستحق للطرف. الرصيد المتاح ${Math.max(0,positiveBalance).toFixed(2)} جنيه.`);
      await this.requireAccounts(client,tenantId,customer?['1000','1010','1020','1100']:['1000','1010','1020','2000']);
      const lines = customer
        ? [{code:this.treasuryCode(method),debit:amount,credit:0},{code:'1100',debit:0,credit:amount}]
        : [{code:'2000',debit:amount,credit:0},{code:this.treasuryCode(method),debit:0,credit:amount}];
      await this.postJournal(client,tenantId,branchId,event.entityId,customer?`تحصيل من العميل ${party.rows[0].name}`:`سداد للمورد ${party.rows[0].name}`,event.occurredAt,lines);
      await this.appendPartyLedger(client,{
        tenantId,branchId,partyType:partyType as 'customer'|'supplier',partyId,sourceEventId:event.eventId,
        documentId:event.entityId,documentType:customer?'customer_receipt':'supplier_payment',
        description:customer?`تحصيل من العميل ${party.rows[0].name}`:`سداد للمورد ${party.rows[0].name}`,
        debit:customer?0:amount,credit:customer?amount:0,occurredAt:event.occurredAt,
      });
      return;
    }

    if (event.type === 'accounting.journal') {
      if (!Array.isArray(payload.lines) || payload.lines.length < 2 || payload.lines.length > 200) throw new BadRequestException('القيد المحاسبي يحتاج سطرين على الأقل.');
      const lines: { code: string; debit: number; credit: number }[] = [];
      let debit = 0, credit = 0;
      for (const raw of payload.lines as any[]) {
        const lineDebit = money(raw.debit ?? 0);
        const lineCredit = money(raw.credit ?? 0);
        if ((lineDebit > 0) === (lineCredit > 0)) throw new BadRequestException('كل سطر يجب أن يكون مدينًا أو دائنًا فقط.');
        const code = String(raw.accountCode ?? '');
        if (!code) throw new BadRequestException('كل سطر يحتاج كود حساب.');
        lines.push({ code, debit: lineDebit, credit: lineCredit });
        debit += lineDebit; credit += lineCredit;
      }
      if (Math.abs(round2(debit) - round2(credit)) > 0.01 || debit <= 0) throw new BadRequestException('القيد غير متوازن.');
      await this.requireAccounts(client, tenantId, [...new Set(lines.map((line) => line.code))]);
      await this.postJournal(client, tenantId, branchId, event.entityId, String(payload.description ?? 'قيد يدوي'), event.occurredAt, lines);
      return;
    }

    throw new BadRequestException(`نوع العملية غير مدعوم: ${event.type}`);
  }

  async catalog(token: string, deviceId: string, after: string) {
    const client = await this.pool.connect();
    try {
      const device = await this.authorize(client, token, deviceId);
      let afterAt: string | null = null;
      let afterId = '00000000-0000-0000-0000-000000000000';
      if (after) {
        const [timestamp, id] = after.split('|');
        const parsed = new Date(timestamp);
        if (Number.isNaN(parsed.getTime())) throw new BadRequestException('تاريخ تحديث الأصناف غير صحيح.');
        afterAt = parsed.toISOString();
        if (id) afterId = id;
      }
      const result = await client.query(
        `select p.id,p.sku,p.barcode,p.name,p.unit,p.price,b.avg_cost as cost,
                b.stock,b.initialized as stock_initialized,p.updated_at
         from products p left join branch_product_stock b
           on b.product_id=p.id and b.tenant_id=p.tenant_id and b.branch_id=$2
         where p.tenant_id=$1 and p.active=true
           and ($3::timestamptz is null or (p.updated_at,p.id)>($3::timestamptz,$4::uuid))
         order by p.updated_at asc,p.id asc limit 1000`,
        [device.tenant_id, device.branch_id, afterAt, afterId],
      );
      const last = result.rows[result.rows.length - 1];
      const nextUpdatedAt = last ? `${new Date(last.updated_at).toISOString()}|${last.id}` : after;
      return { products: result.rows.map((row: any) => ({ ...row, stock: row.stock ?? 0, stock_initialized: row.stock_initialized ?? false })), nextUpdatedAt, hasMore: result.rowCount === 1000 };
    } finally { client.release(); }
  }

  private async currentCursor() {
    const result = await this.pool.query('select coalesce(max(cursor),0)::bigint as cursor from sync_events');
    return Number(result.rows[0].cursor);
  }

  async pull(token: string, deviceId: string, after: number) {
    if (!Number.isSafeInteger(after) || after < 0) throw new BadRequestException('مؤشر المزامنة غير صحيح.');
    const client = await this.pool.connect();
    try {
      const device = await this.authorize(client, token, deviceId);
      const result = await client.query(
        `select cursor,event_id,device_id,event_type,entity_id,payload,occurred_at
         from sync_events where tenant_id=$1 and branch_id=$4 and cursor>$2 and device_id<>$3 order by cursor asc limit 500`,
        [device.tenant_id, after, deviceId, device.branch_id],
      );
      return { events: result.rows, nextCursor: result.rows.length ? Number(result.rows[result.rows.length - 1].cursor) : after, hasMore: result.rowCount === 500 };
    } finally { client.release(); }
  }

  async status(token: string, deviceId: string) {
    const client = await this.pool.connect();
    try {
      const device = await this.authorize(client, token, deviceId);
      const result = await client.query('select count(*)::int as events from sync_events where tenant_id=$1 and branch_id=$2', [device.tenant_id, device.branch_id]);
      return { deviceId, lastSequence: Number(device.last_sequence), serverEvents: result.rows[0].events, online: true };
    } finally { client.release(); }
  }
}

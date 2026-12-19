import {
  BadRequestException,
  Controller,
  Get,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Inject } from "@nestjs/common";
import { Pool } from "pg";
import { PG_POOL } from "../database/database.module";
import { SessionAuthGuard, PermissionsGuard } from "../auth/auth.guard";
import { RequirePermissions } from "../auth/permissions";
const {
  movingAverageForecast,
  statisticalAnomalies,
} = require("../domain/business-insights.cjs");

@Controller("reports")
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class ReportsController {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  @Get("dashboard")
  @RequirePermissions("reports.view")
  async dashboard(@Req() req: any, @Query("days") rawDays?: string) {
    const days = Math.max(7, Math.min(365, Number(rawDays ?? 30) || 30));
    const sales = await this.pool.query(
      `select coalesce(count(*),0)::int as invoices,
              coalesce(sum(total),0)::numeric(14,2) as revenue,
              coalesce(sum(paid),0)::numeric(14,2) as paid,
              coalesce(sum(total-paid),0)::numeric(14,2) as outstanding
       from sales where tenant_id=$1 and ($2::uuid is null or branch_id=$2)
         and created_at>=now()-($3::text||' days')::interval`,
      [req.auth.tenantId, req.auth.branchId, days],
    );
    const gross = await this.pool.query(
      `select coalesce(sum(si.net_amount-si.cost_amount),0)::numeric(14,2) as gross_profit
       from sale_items si join sales s on s.id=si.sale_id
       where s.tenant_id=$1 and ($2::uuid is null or s.branch_id=$2)
         and s.created_at>=now()-($3::text||' days')::interval`,
      [req.auth.tenantId, req.auth.branchId, days],
    );
    const stock = await this.pool.query(
      `select coalesce(sum(stock*avg_cost),0)::numeric(14,2) as stock_value,
              count(*) filter(where initialized=false)::int as uninitialized_lines
       from branch_product_stock where tenant_id=$1 and ($2::uuid is null or branch_id=$2)`,
      [req.auth.tenantId, req.auth.branchId],
    );
    const overdue = await this.pool.query(
      `select coalesce(sum(debit-credit),0)::numeric(14,2) as customer_due
       from party_ledger where tenant_id=$1 and party_type='customer'
         and ($2::uuid is null or branch_id=$2)`,
      [req.auth.tenantId, req.auth.branchId],
    );
    const s = sales.rows[0],
      g = gross.rows[0],
      st = stock.rows[0];
    const revenue = Number(s.revenue),
      grossProfit = Number(g.gross_profit);
    return {
      periodDays: days,
      invoices: Number(s.invoices),
      revenue,
      paid: Number(s.paid),
      outstanding: Number(s.outstanding),
      grossProfit,
      grossMarginPercent:
        revenue > 0 ? Math.round((grossProfit / revenue) * 10000) / 100 : 0,
      stockValue: Number(st.stock_value),
      uninitializedStockLines: Number(st.uninitialized_lines),
      customerDue: Number(overdue.rows[0].customer_due),
      checkedAt: new Date().toISOString(),
    };
  }

  @Get("forecast")
  @RequirePermissions("reports.view")
  async forecast(@Req() req: any, @Query("days") rawDays?: string) {
    const historyDays = Math.max(
      14,
      Math.min(180, Number(rawDays ?? 56) || 56),
    );
    const daily = await this.pool.query(
      `select created_at::date as day,
              sum(total)::numeric(14,2) as revenue
       from sales where tenant_id=$1 and ($2::uuid is null or branch_id=$2)
         and created_at>=now()-($3::text||' days')::interval
       group by created_at::date order by day`,
      [req.auth.tenantId, req.auth.branchId, historyDays],
    );
    const forecast = movingAverageForecast(
      daily.rows.map((row: { revenue: string | number }) =>
        Number(row.revenue),
      ),
      historyDays,
    );
    return {
      ...forecast,
      disclaimer:
        "تقدير تاريخي غير ضمان للمبيعات؛ لا يستبدل خطط المخزون الموسمية أو موافقات المشتريات.",
    };
  }

  @Get("slow-movers")
  @RequirePermissions("inventory.manage")
  async slowMovers(@Req() req: any, @Query("days") rawDays?: string) {
    const days = Math.max(7, Math.min(365, Number(rawDays ?? 90) || 90));
    const result = await this.pool.query(
      `select p.id,p.sku,p.name,p.unit,p.price,b.stock,b.avg_cost,
              coalesce(x.quantity,0)::numeric(14,3) as sold_quantity,
              coalesce(x.revenue,0)::numeric(14,2) as revenue
       from products p join branch_product_stock b on b.product_id=p.id and b.tenant_id=p.tenant_id
       left join (
         select si.product_id,s.branch_id,sum(si.quantity)::numeric(14,3) quantity,sum(si.net_amount)::numeric(14,2) revenue
         from sale_items si join sales s on s.id=si.sale_id
         where s.tenant_id=$1 and s.created_at>=now()-($3::text||' days')::interval
         group by si.product_id,s.branch_id
       ) x on x.product_id=p.id and x.branch_id=b.branch_id
       where p.tenant_id=$1 and p.active=true and b.initialized=true and ($2::uuid is null or b.branch_id=$2)
       order by sold_quantity asc,b.stock desc,p.name limit 300`,
      [req.auth.tenantId, req.auth.branchId, days],
    );
    return { periodDays: days, count: result.rowCount, items: result.rows };
  }

  @Get("anomalies")
  @RequirePermissions("reports.view")
  async anomalies(@Req() req: any, @Query("days") rawDays?: string) {
    const days = Math.max(7, Math.min(90, Number(rawDays ?? 30) || 30));
    const result = await this.pool.query(
      `select created_at::date as day,count(*)::int invoices,sum(total)::numeric(14,2) revenue
       from sales where tenant_id=$1 and ($2::uuid is null or branch_id=$2)
         and created_at>=now()-($3::text||' days')::interval
       group by created_at::date order by day desc`,
      [req.auth.tenantId, req.auth.branchId, days],
    );
    const items = statisticalAnomalies(result.rows);
    return { periodDays: days, items };
  }

  @Get("reconciliation")
  @RequirePermissions("accounting.view")
  async reconciliation(@Req() req: any) {
    const journal = await this.pool.query(
      `select coalesce(sum(jl.debit),0)::numeric(14,2) as debit,
              coalesce(sum(jl.credit),0)::numeric(14,2) as credit
       from journal_lines jl join journal_entries je on je.id=jl.entry_id
       where je.tenant_id=$1 and ($2::uuid is null or je.branch_id=$2)`,
      [req.auth.tenantId, req.auth.branchId],
    );
    const stock = await this.pool.query(
      `select coalesce(sum(b.stock*b.avg_cost),0)::numeric(14,2) as stock_value,
              count(*) filter(where b.initialized=false)::int as uninitialized_lines,
              count(*)::int as stock_lines
       from branch_product_stock b
       where b.tenant_id=$1 and ($2::uuid is null or b.branch_id=$2)`,
      [req.auth.tenantId, req.auth.branchId],
    );
    const inventoryAccount = await this.pool.query(
      `select coalesce(sum(jl.debit-jl.credit),0)::numeric(14,2) as balance
       from journal_lines jl join journal_entries je on je.id=jl.entry_id
       where je.tenant_id=$1 and jl.account_code='1200' and ($2::uuid is null or je.branch_id=$2)`,
      [req.auth.tenantId, req.auth.branchId],
    );
    const debit = Number(journal.rows[0].debit);
    const credit = Number(journal.rows[0].credit);
    const stockValue = Number(stock.rows[0].stock_value);
    const inventoryBalance = Number(inventoryAccount.rows[0].balance);
    return {
      journalBalanced: Math.abs(debit - credit) < 0.01,
      journalDebit: debit,
      journalCredit: credit,
      stockValue,
      inventoryAccountBalance: inventoryBalance,
      inventoryBalanced: Math.abs(stockValue - inventoryBalance) < 0.01,
      uninitializedStockLines: Number(stock.rows[0].uninitialized_lines),
      stockLines: Number(stock.rows[0].stock_lines),
      checkedAt: new Date().toISOString(),
    };
  }

  @Get("low-stock")
  @RequirePermissions("inventory.manage")
  async lowStock(@Req() req: any) {
    const result = await this.pool.query(
      `select p.id,p.sku,p.name,p.unit,p.price,b.stock,b.avg_cost,
              coalesce(p.min_stock,0)::numeric(14,3) as reorder_level
       from products p join branch_product_stock b on b.product_id=p.id and b.tenant_id=p.tenant_id
       where p.tenant_id=$1 and p.active=true and ($2::uuid is null or b.branch_id=$2)
         and b.initialized=true and b.stock<=coalesce(p.min_stock,0)
       order by (b.stock-coalesce(p.min_stock,0)) asc,p.name limit 1000`,
      [req.auth.tenantId, req.auth.branchId],
    );
    return { count: result.rowCount, items: result.rows };
  }

  @Get("trial-balance")
  @RequirePermissions("accounting.view")
  async trialBalance(
    @Req() req: any,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    if (from && Number.isNaN(Date.parse(from)))
      throw new BadRequestException("تاريخ البداية غير صحيح.");
    if (to && Number.isNaN(Date.parse(to)))
      throw new BadRequestException("تاريخ النهاية غير صحيح.");
    if (from && to && Date.parse(from) > Date.parse(to))
      throw new BadRequestException(
        "تاريخ البداية يجب ألا يتجاوز تاريخ النهاية.",
      );
    const result = await this.pool.query(
      `select a.code,a.name,a.account_type,
        coalesce(b.debit,0)::numeric(14,2) as debit,
        coalesce(b.credit,0)::numeric(14,2) as credit,
        coalesce(b.debit-b.credit,0)::numeric(14,2) as net_balance
       from accounts a left join (
         select jl.account_code,sum(jl.debit)::numeric(14,2) as debit,sum(jl.credit)::numeric(14,2) as credit
         from journal_lines jl join journal_entries je on je.id=jl.entry_id
         where je.tenant_id=$1 and ($2::date is null or je.created_at::date >= $2::date)
           and ($3::date is null or je.created_at::date <= $3::date)
           and ($4::uuid is null or je.branch_id=$4)
         group by jl.account_code
       ) b on b.account_code=a.code
       where a.tenant_id=$1 and a.active=true order by a.code`,
      [req.auth.tenantId, from || null, to || null, req.auth.branchId],
    );
    const debit = result.rows.reduce(
      (s: number, r: any) => s + Number(r.debit),
      0,
    );
    const credit = result.rows.reduce(
      (s: number, r: any) => s + Number(r.credit),
      0,
    );
    return {
      rows: result.rows,
      totalDebit: Number(debit.toFixed(2)),
      totalCredit: Number(credit.toFixed(2)),
      balanced: Math.abs(debit - credit) < 0.01,
    };
  }

  @Get("audit")
  @RequirePermissions("audit.view")
  async audit(@Req() req: any, @Query("limit") rawLimit?: string) {
    const limit = Math.max(1, Math.min(200, Number(rawLimit ?? 100) || 100));
    const result = await this.pool.query(
      `select a.id,a.action,a.entity_type,a.entity_id,a.details,a.created_at,u.display_name,b.name as branch_name
       from audit_log a left join app_users u on u.id=a.user_id left join branches b on b.id=a.branch_id
       where a.tenant_id=$1 and ($2::uuid is null or a.branch_id=$2)
       order by a.created_at desc,a.id desc limit $3`,
      [req.auth.tenantId, req.auth.branchId, limit],
    );
    return result.rows;
  }

  @Get("daily-sales")
  @RequirePermissions("reports.view")
  async dailySales(@Req() req: any, @Query("days") rawDays?: string) {
    const days = Math.max(1, Math.min(90, Number(rawDays ?? 30) || 30));
    const result = await this.pool.query(
      `select created_at::date as day,count(*)::int as invoices,sum(subtotal)::numeric(14,2) as subtotal,
        sum(discount_amount)::numeric(14,2) as discounts,sum(tax_amount)::numeric(14,2) as tax,
        sum(total)::numeric(14,2) as total,sum(paid)::numeric(14,2) as paid,sum(total-paid)::numeric(14,2) as due
       from sales where tenant_id=$1 and ($2::uuid is null or branch_id=$2) and created_at>=now()-($3::text||' days')::interval
       group by created_at::date order by day desc`,
      [req.auth.tenantId, req.auth.branchId, days],
    );
    return result.rows;
  }
}

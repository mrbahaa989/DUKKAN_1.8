import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Inject } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { PG_POOL } from "../database/database.module";
import { SessionAuthGuard, PermissionsGuard } from "../auth/auth.guard";
import { RequirePermissions } from "../auth/permissions";
import { CreateProductDto, UpdateProductDto } from "./dto";

@Controller("products")
@UseGuards(SessionAuthGuard, PermissionsGuard)
export class ProductsController {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  @Get()
  @RequirePermissions("products.view")
  async list(
    @Req() req: any,
    @Query("branchId") branchId?: string,
    @Query("q") query?: string,
  ) {
    const branch = req.auth.branchId ?? branchId;
    if (!branch)
      throw new BadRequestException("حدد الفرع لعرض رصيده من الأصناف.");
    if (req.auth.branchId && branch !== req.auth.branchId)
      throw new BadRequestException("لا يمكنك عرض مخزون فرع آخر.");
    const result = await this.pool.query(
      `      select p.id,p.sku,p.barcode,p.name,p.unit,p.price,p.min_stock,b.avg_cost as cost,b.stock,b.initialized as stock_initialized,p.active,p.eta_item_code,p.eta_item_code_type,p.tax_category_code,p.updated_at
       from products p left join branch_product_stock b on b.product_id=p.id and b.tenant_id=p.tenant_id and b.branch_id=$2
       where p.tenant_id=$1 and ($3::text is null or p.name ilike '%'||$3||'%' or p.sku ilike '%'||$3||'%' or coalesce(p.barcode,'') ilike '%'||$3||'%')
       order by p.name limit 1000`,
      [req.auth.tenantId, branch, query?.trim() || null],
    );
    return result.rows;
  }

  @Post()
  @RequirePermissions("products.manage")
  async create(@Req() req: any, @Body() dto: CreateProductDto) {
    const id = randomUUID();
    const sku = dto.sku.trim().toUpperCase();
    const client = await this.pool.connect();
    try {
      await client.query("begin");
      const duplicate = await client.query(
        "select 1 from products where tenant_id=$1 and lower(sku)=lower($2) limit 1",
        [req.auth.tenantId, sku],
      );
      if (duplicate.rowCount)
        throw new ConflictException("كود الصنف مستخدم بالفعل في الشركة.");
      const product = await client.query(
        `insert into products(id,tenant_id,sku,barcode,name,unit,price,cost,min_stock,stock,active,eta_item_code,eta_item_code_type,tax_category_code,updated_at)
         values($1,$2,$3,$4,$5,$6,$7,$8,$9,0,true,$10,$11,$12,now()) returning id,sku,barcode,name,unit,price,cost,min_stock,active,eta_item_code,eta_item_code_type,tax_category_code`,
        [
          id,
          req.auth.tenantId,
          sku,
          dto.barcode?.trim() || null,
          dto.name.trim(),
          dto.unit?.trim() || "قطعة",
          dto.price,
          dto.cost,
          dto.minStock ?? 0,
          dto.etaItemCode?.trim() || null,
          dto.etaItemCodeType ?? null,
          dto.taxCategoryCode?.trim() || null,
        ],
      );
      await client.query(
        `insert into branch_product_stock(tenant_id,branch_id,product_id,stock,avg_cost,initialized)
         select $1,b.id,$2,0,$3,false from branches b where b.tenant_id=$1 and b.active=true
         on conflict(branch_id,product_id) do nothing`,
        [req.auth.tenantId, id, dto.cost],
      );
      await client.query(
        `insert into audit_log(tenant_id,branch_id,user_id,action,entity_type,entity_id,details)
         values($1,$2,$3,'product.created','product',$4,$5)`,
        [
          req.auth.tenantId,
          req.auth.branchId,
          req.auth.userId,
          id,
          JSON.stringify({ sku, name: dto.name }),
        ],
      );
      await client.query("commit");
      return {
        ...product.rows[0],
        stock: 0,
        stock_initialized: false,
        message:
          "أُضيف الصنف إلى الفروع. يجب ضبط رصيد أول المدة لكل فرع قبل البيع أو الشراء.",
      };
    } catch (error) {
      await client.query("rollback");
      if ((error as { code?: string }).code === "23505")
        throw new ConflictException("كود الصنف مستخدم بالفعل في الشركة.");
      throw error;
    } finally {
      client.release();
    }
  }

  @Patch(":id")
  @RequirePermissions("products.manage")
  async update(@Req() req: any, @Body() dto: UpdateProductDto) {
    const id = req.params.id as string;
    const keys = Object.keys(dto);
    if (!keys.length)
      throw new BadRequestException("لا توجد بيانات لتحديث الصنف.");
    const sets: string[] = [];
    const values: any[] = [id, req.auth.tenantId];
    const dtoValues = dto as unknown as Record<string, unknown>;
    const map: Record<string, string> = {
      name: "name",
      barcode: "barcode",
      unit: "unit",
      price: "price",
      active: "active",
      minStock: "min_stock",
      etaItemCode: "eta_item_code",
      etaItemCodeType: "eta_item_code_type",
      taxCategoryCode: "tax_category_code",
    };
    for (const key of keys) {
      if (!map[key]) continue;
      const dtoValue = dtoValues[key];
      values.push(
        key === "barcode"
          ? typeof dtoValue === "string"
            ? dtoValue.trim() || null
            : null
          : typeof dtoValue === "string"
            ? dtoValue.trim()
            : dtoValue,
      );
      sets.push(`${map[key]}=$${values.length}`);
    }
    if (!sets.length)
      throw new BadRequestException("لا توجد حقول صالحة للتحديث.");
    sets.push("updated_at=now()");
    const client = await this.pool.connect();
    try {
      await client.query("begin");
      const result = await client.query(
        `update products set ${sets.join(",")} where id=$1 and tenant_id=$2 returning id,sku,barcode,name,unit,price,cost,min_stock,active,eta_item_code,eta_item_code_type,tax_category_code`,
        values,
      );
      if (!result.rowCount)
        throw new BadRequestException("الصنف غير موجود في الشركة.");
      await client.query(
        `insert into audit_log(tenant_id,branch_id,user_id,action,entity_type,entity_id,details)
         values($1,$2,$3,'product.updated','product',$4,$5)`,
        [
          req.auth.tenantId,
          req.auth.branchId,
          req.auth.userId,
          id,
          JSON.stringify(dto),
        ],
      );
      await client.query("commit");
      return result.rows[0];
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
  }
}

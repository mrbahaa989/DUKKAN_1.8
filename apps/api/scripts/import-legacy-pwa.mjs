import fs from 'node:fs';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export function normalizeLegacyPwaBackup(raw) {
  if (!raw || typeof raw !== 'object' || !raw.meta?.secret || !Array.isArray(raw.products)) {
    throw new Error('The file is not a valid Dukkan PWA backup');
  }
  const seen = new Set();
  const products = [];
  for (const [index, source] of raw.products.entries()) {
    if (!source || typeof source !== 'object') continue;
    const name = String(source.name ?? '').trim().slice(0, 200);
    if (!name) continue;
    let sku = String(source.sku ?? '').trim().toUpperCase().slice(0, 80);
    if (!sku) sku = `PWA-${String(source.id ?? index + 1).replace(/[^A-Za-z0-9_-]/g, '').toUpperCase().slice(0, 50) || randomUUID().replace(/-/g, '').toUpperCase()}`;
    if (seen.has(sku)) {
      sku = `PWA-${randomUUID().replace(/-/g, '').toUpperCase()}`;
    }
    seen.add(sku);
    const price = Number(source.price ?? 0);
    const cost = Number(source.cost ?? 0);
    const stock = Number(source.stock ?? 0);
    if (!Number.isFinite(price) || price < 0 || !Number.isFinite(cost) || cost < 0 || !Number.isFinite(stock) || stock < 0) {
      throw new Error(`Invalid product numbers for "${name}"`);
    }
    products.push({
      name,
      sku,
      barcode: String(source.barcode ?? '').trim() || null,
      unit: String(source.unit ?? 'قطعة').trim().slice(0, 40) || 'قطعة',
      price,
      cost,
      stock,
      active: source.active !== false,
    });
  }
  return { products, sourceProductCount: raw.products.length, salesCount: Array.isArray(raw.sales) ? raw.sales.length : 0 };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { DATABASE_URL, TENANT_ID, BRANCH_ID, PWA_BACKUP_FILE, DRY_RUN = 'false' } = process.env;
  if (!DATABASE_URL || !TENANT_ID || !BRANCH_ID || !PWA_BACKUP_FILE) {
    throw new Error('DATABASE_URL, TENANT_ID, BRANCH_ID and PWA_BACKUP_FILE are required');
  }
  const raw = JSON.parse(fs.readFileSync(PWA_BACKUP_FILE, 'utf8'));
  const normalized = normalizeLegacyPwaBackup(raw);
  const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 1 });

  try {
    const client = await pool.connect();
    try {
      await client.query('begin');
      const tenant = await client.query('select id,currency from tenants where id=$1', [TENANT_ID]);
      if (!tenant.rowCount) throw new Error('TENANT_ID does not exist');
      const branch = await client.query('select id from branches where id=$1 and tenant_id=$2 and active=true', [BRANCH_ID, TENANT_ID]);
      if (!branch.rowCount) throw new Error('BRANCH_ID does not exist or is inactive for TENANT_ID');

      let created = 0;
      let updated = 0;
      for (const product of normalized.products) {
        const existing = await client.query(
          'select id,sku,barcode,name,unit,price,cost,active from products where tenant_id=$1 and lower(sku)=lower($2)',
          [TENANT_ID, product.sku],
        );
        let productId;
        if (existing.rowCount) {
          productId = existing.rows[0].id;
          await client.query(
            `update products set barcode=$3,name=$4,unit=$5,price=$6,cost=$7,active=$8,updated_at=now()
             where id=$1 and tenant_id=$2`,
            [productId, TENANT_ID, product.barcode, product.name, product.unit, product.price, product.cost, product.active],
          );
          updated++;
        } else {
          productId = randomUUID();
          await client.query(
            `insert into products(id,tenant_id,sku,barcode,name,unit,price,cost,stock,active,updated_at)
             values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now())`,
            [productId, TENANT_ID, product.sku, product.barcode, product.name, product.unit, product.price, product.cost, product.stock, product.active],
          );
          created++;
        }
        await client.query(
          `insert into branch_product_stock(tenant_id,branch_id,product_id,stock,avg_cost,initialized,updated_at)
           values($1,$2,$3,$4,$5,true,now())
           on conflict(branch_id,product_id) do update set
             stock=excluded.stock,avg_cost=excluded.avg_cost,initialized=true,updated_at=now()`,
          [TENANT_ID, BRANCH_ID, productId, product.stock, product.cost],
        );
        await client.query(
          `insert into audit_log(tenant_id,branch_id,action,entity_type,entity_id,details)
           values($1,$2,'pwa.migration','product',$3,$4)`,
          [TENANT_ID, BRANCH_ID, productId, JSON.stringify({ sku: product.sku, source: 'PWA backup', salesCountNotMigrated: normalized.salesCount })],
        );
      }
      if (DRY_RUN.toLowerCase() === 'true') await client.query('rollback');
      else await client.query('commit');
      process.stdout.write(JSON.stringify({
        mode: DRY_RUN.toLowerCase() === 'true' ? 'dry-run' : 'committed',
        sourceProducts: normalized.sourceProductCount,
        importedProducts: normalized.products.length,
        created,
        updated,
        salesNotMigrated: normalized.salesCount,
        note: 'This staged import migrates products and opening branch stock only. Historical sales, parties, moves and accounting require separate reconciliation.',
      }, null, 2) + '\n');
    } catch (error) {
      await client.query('rollback');
      throw error;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

-- Phase 6: user sessions, branch stock, purchasing, returns and tax-aware accounting.
-- Existing tenant-wide stock is copied automatically only when a tenant has exactly one active branch.
-- Multi-branch tenants require an explicit opening-balance reconciliation per branch/product.

create table if not exists auth_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references app_users(id) on delete cascade,
  token_hash char(64) not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index if not exists auth_sessions_user_active on auth_sessions(user_id, expires_at) where revoked_at is null;
create table if not exists offline_grants (
  id uuid primary key,
  user_id uuid not null references app_users(id) on delete cascade,
  token_hash char(64) not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists offline_grants_user_active on offline_grants(user_id,expires_at) where revoked_at is null;

create table if not exists auth_login_limits (
  identity_key text primary key,
  window_started_at timestamptz not null,
  attempts integer not null default 0,
  blocked_until timestamptz
);

insert into accounts(tenant_id,code,name,account_type)
select t.id, a.code, a.name, a.account_type
from tenants t cross join (values
  ('1010','البنك','asset'),('1020','تحصيلات البطاقات','asset'),
  ('1300','ضريبة قيمة مضافة قابلة للخصم','asset'),
  ('2000','الموردون','liability'),
  ('2100','ضريبة قيمة مضافة مستحقة','liability'),('2200','أرصدة دائنة للعملاء','liability'),
  ('3000','أرصدة افتتاحية وحقوق ملكية','equity'),
  ('4100','خصومات المبيعات','revenue'),
  ('4200','مردودات ومسموحات المبيعات','revenue'),('4300','أرباح تسويات المخزون','revenue'),
  ('4400','أرباح فروق مردودات المشتريات','revenue'),('5200','مصروف عجز وتالف المخزون','expense'),
  ('5300','خسائر فروق مردودات المشتريات','expense')
) as a(code,name,account_type)
on conflict (tenant_id,code) do nothing;

alter table sales add column if not exists subtotal numeric(14,2) not null default 0 check (subtotal >= 0);
alter table sales add column if not exists discount_amount numeric(14,2) not null default 0 check (discount_amount >= 0);
alter table sales add column if not exists tax_rate numeric(7,4) not null default 0 check (tax_rate >= 0 and tax_rate <= 100);
alter table sales add column if not exists tax_amount numeric(14,2) not null default 0 check (tax_amount >= 0);
alter table sales add column if not exists customer_id uuid;
alter table tenants add column if not exists default_tax_rate numeric(7,4) not null default 0 check(default_tax_rate >= 0 and default_tax_rate <= 100);
update sales set subtotal=total where subtotal=0 and total>0;
alter table sale_items add column if not exists unit_cost numeric(14,2) not null default 0 check(unit_cost >= 0);
alter table inventory_movements alter column device_id drop not null;
alter table sale_items add column if not exists returned_quantity numeric(14,3) not null default 0 check(returned_quantity >= 0);
alter table sale_items alter column unit_cost type numeric(14,4);
alter table sale_items add column if not exists net_amount numeric(14,2) not null default 0 check(net_amount >= 0);
alter table sale_items add column if not exists tax_amount numeric(14,2) not null default 0 check(tax_amount >= 0);
alter table sale_items add column if not exists cost_amount numeric(14,2) not null default 0 check(cost_amount >= 0);
alter table sale_items add column if not exists returned_subtotal numeric(14,2) not null default 0 check(returned_subtotal >= 0);
alter table sale_items add column if not exists returned_tax_amount numeric(14,2) not null default 0 check(returned_tax_amount >= 0);
alter table sale_items add column if not exists returned_cost_amount numeric(14,2) not null default 0 check(returned_cost_amount >= 0);
update sale_items set net_amount=round(quantity*unit_price,2),cost_amount=round(quantity*unit_cost,2) where net_amount=0 and tax_amount=0 and cost_amount=0;

create table if not exists suppliers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  phone text,
  tax_number text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique(tenant_id,id)
);

create table if not exists purchases (
  id uuid primary key,
  tenant_id uuid not null references tenants(id),
  branch_id uuid not null references branches(id),
  device_id uuid not null references devices(id),
  supplier_id uuid,
  subtotal numeric(14,2) not null check(subtotal >= 0),
  discount_amount numeric(14,2) not null default 0 check(discount_amount >= 0),
  tax_rate numeric(7,4) not null default 0 check(tax_rate >= 0 and tax_rate <= 100),
  tax_amount numeric(14,2) not null default 0 check(tax_amount >= 0),
  total numeric(14,2) not null check(total >= 0),
  paid numeric(14,2) not null check(paid >= 0 and paid <= total),
  payment_method text not null default 'cash',
  created_at timestamptz not null,
  foreign key(tenant_id,supplier_id) references suppliers(tenant_id,id)
);

create table if not exists purchase_items (
  id bigserial primary key,
  purchase_id uuid not null references purchases(id) on delete cascade,
  product_id uuid not null references products(id),
  quantity numeric(14,3) not null check(quantity > 0),
  unit_cost numeric(14,4) not null check(unit_cost >= 0),
  net_amount numeric(14,2) not null default 0 check(net_amount >= 0),
  tax_amount numeric(14,2) not null default 0 check(tax_amount >= 0),
  returned_quantity numeric(14,3) not null default 0 check(returned_quantity >= 0),
  returned_net_amount numeric(14,2) not null default 0 check(returned_net_amount >= 0),
  returned_tax_amount numeric(14,2) not null default 0 check(returned_tax_amount >= 0),
  check(returned_quantity <= quantity)
);
update purchase_items pi set net_amount=round(pi.quantity*pi.unit_cost,2)
where net_amount=0 and tax_amount=0;

create table if not exists purchase_returns (
  id uuid primary key,
  tenant_id uuid not null references tenants(id),
  branch_id uuid not null references branches(id),
  device_id uuid not null references devices(id),
  purchase_id uuid not null references purchases(id),
  subtotal numeric(14,2) not null check(subtotal >= 0),
  tax_amount numeric(14,2) not null check(tax_amount >= 0),
  total numeric(14,2) not null check(total >= 0),
  refund_method text not null check(refund_method in ('cash','credit')),
  created_at timestamptz not null
);
create table if not exists purchase_return_items (
  id bigserial primary key,
  return_id uuid not null references purchase_returns(id) on delete cascade,
  purchase_item_id bigint not null references purchase_items(id),
  product_id uuid not null references products(id),
  quantity numeric(14,3) not null check(quantity > 0),
  subtotal numeric(14,2) not null check(subtotal >= 0),
  tax_amount numeric(14,2) not null check(tax_amount >= 0),
  carrying_cost numeric(14,2) not null check(carrying_cost >= 0)
);

create table if not exists sales_returns (
  id uuid primary key,
  tenant_id uuid not null references tenants(id),
  branch_id uuid not null references branches(id),
  device_id uuid not null references devices(id),
  sale_id uuid not null references sales(id),
  subtotal numeric(14,2) not null check(subtotal >= 0),
  tax_amount numeric(14,2) not null check(tax_amount >= 0),
  total numeric(14,2) not null check(total >= 0),
  refund_method text not null check(refund_method in ('cash','credit')),
  created_at timestamptz not null
);
create table if not exists sale_return_items (
  id bigserial primary key,
  return_id uuid not null references sales_returns(id) on delete cascade,
  sale_item_id bigint not null references sale_items(id),
  product_id uuid not null references products(id),
  quantity numeric(14,3) not null check(quantity > 0),
  subtotal numeric(14,2) not null check(subtotal >= 0),
  tax_amount numeric(14,2) not null check(tax_amount >= 0),
  cost_amount numeric(14,2) not null check(cost_amount >= 0)
);

create unique index if not exists branches_tenant_id_uq on branches(tenant_id,id);
create unique index if not exists products_tenant_id_uq on products(tenant_id,id);
create unique index if not exists devices_tenant_branch_id_uq on devices(tenant_id,branch_id,id);

-- Enforce tenant/branch/device consistency at the database boundary as well as in API code.
alter table devices add constraint devices_tenant_branch_fk
  foreign key(tenant_id,branch_id) references branches(tenant_id,id);
alter table sales add constraint sales_tenant_branch_fk
  foreign key(tenant_id,branch_id) references branches(tenant_id,id);
alter table sales add constraint sales_device_scope_fk
  foreign key(tenant_id,branch_id,device_id) references devices(tenant_id,branch_id,id);
alter table purchases add constraint purchases_tenant_branch_fk
  foreign key(tenant_id,branch_id) references branches(tenant_id,id);
alter table purchases add constraint purchases_device_scope_fk
  foreign key(tenant_id,branch_id,device_id) references devices(tenant_id,branch_id,id);
alter table purchase_returns add constraint purchase_returns_tenant_branch_fk
  foreign key(tenant_id,branch_id) references branches(tenant_id,id);
alter table purchase_returns add constraint purchase_returns_device_scope_fk
  foreign key(tenant_id,branch_id,device_id) references devices(tenant_id,branch_id,id);
alter table sales_returns add constraint sales_returns_tenant_branch_fk
  foreign key(tenant_id,branch_id) references branches(tenant_id,id);
alter table sales_returns add constraint sales_returns_device_scope_fk
  foreign key(tenant_id,branch_id,device_id) references devices(tenant_id,branch_id,id);
alter table journal_entries add constraint journal_entries_tenant_branch_fk
  foreign key(tenant_id,branch_id) references branches(tenant_id,id);
alter table inventory_movements add constraint inventory_movements_tenant_branch_fk
  foreign key(tenant_id,branch_id) references branches(tenant_id,id);
alter table inventory_movements add constraint inventory_movements_product_tenant_fk
  foreign key(tenant_id,product_id) references products(tenant_id,id);
alter table sync_events add constraint sync_events_tenant_branch_fk
  foreign key(tenant_id,branch_id) references branches(tenant_id,id);
alter table sync_events add constraint sync_events_device_scope_fk
  foreign key(tenant_id,branch_id,device_id) references devices(tenant_id,branch_id,id);
alter table audit_log add constraint audit_log_tenant_branch_fk
  foreign key(tenant_id,branch_id) references branches(tenant_id,id);

create table if not exists branch_product_stock (
  branch_id uuid not null references branches(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  tenant_id uuid not null references tenants(id) on delete cascade,
  stock numeric(14,3) not null default 0 check(stock >= 0),
  avg_cost numeric(14,4) not null default 0 check(avg_cost >= 0),
  initialized boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key(branch_id,product_id),
  unique(tenant_id,branch_id,product_id),
  foreign key(tenant_id,branch_id) references branches(tenant_id,id) on delete cascade,
  foreign key(tenant_id,product_id) references products(tenant_id,id) on delete cascade
);
create index if not exists branch_product_stock_tenant_product on branch_product_stock(tenant_id,product_id);

-- Do not duplicate a historical global balance across branches. Single-branch tenants can be migrated safely.
insert into branch_product_stock(tenant_id,branch_id,product_id,stock,avg_cost,initialized)
select p.tenant_id, b.id, p.id,
       case when counts.active_branches=1 then p.stock else 0 end, p.cost,
       counts.active_branches=1
from products p
join branches b on b.tenant_id=p.tenant_id and b.active=true
join lateral (select count(*)::int as active_branches from branches bx where bx.tenant_id=p.tenant_id and bx.active=true) counts on true
on conflict(branch_id,product_id) do nothing;

create table if not exists audit_log (
  id bigserial primary key,
  tenant_id uuid not null references tenants(id),
  branch_id uuid references branches(id),
  user_id uuid references app_users(id),
  device_id uuid references devices(id),
  action text not null,
  entity_type text not null,
  entity_id text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_log_tenant_created on audit_log(tenant_id,created_at desc);

insert into permissions(code,description) values
 ('purchases.create','تسجيل المشتريات'),('purchases.view','عرض المشتريات'),('sales.return','تسجيل مرتجعات المبيعات'),
 ('sales.discount','منح خصم على المبيعات'),('suppliers.manage','إدارة الموردين'),('inventory.opening','إعداد أرصدة أول المدة'),('settings.manage','إدارة إعدادات الشركة'),('products.view','عرض الأصناف'),('branches.manage','إدارة فروع الشركة'),('purchases.discount','منح خصومات على المشتريات'),('purchases.return','تسجيل مرتجعات المشتريات')
on conflict(code) do nothing;
insert into role_permissions(role_id,permission_code)
select r.id,p.code from roles r cross join permissions p
where r.code='manager' and p.code in ('purchases.create','purchases.view','purchases.return','sales.return','suppliers.manage','inventory.opening')
on conflict do nothing;

-- Grant newly introduced permissions to the owner role in existing tenants.
insert into role_permissions(role_id,permission_code)
select r.id,p.code from roles r cross join permissions p where r.code='owner'
on conflict do nothing;

insert into role_permissions(role_id,permission_code)
select r.id,p.code from roles r cross join permissions p
where r.code in ('manager','cashier') and p.code='products.view'
on conflict do nothing;

-- Preserve the accounting value of legacy stock migrated for single-branch tenants.
do $$
declare r record; entry_id uuid; stock_value numeric(14,2);
begin
  for r in
    select b.tenant_id,b.branch_id from branch_product_stock b
    group by b.tenant_id,b.branch_id
    having bool_and(b.initialized)
  loop
    select coalesce(sum(stock*avg_cost),0)::numeric(14,2) into stock_value
    from branch_product_stock where tenant_id=r.tenant_id and branch_id=r.branch_id and initialized=true;
    if stock_value>0 and not exists (
      select 1 from journal_entries where tenant_id=r.tenant_id and branch_id=r.branch_id and description='قيد افتتاحي لترحيل رصيد المخزون'
    ) then
      entry_id := gen_random_uuid();
      insert into journal_entries(id,tenant_id,branch_id,description,created_at)
      values(entry_id,r.tenant_id,r.branch_id,'قيد افتتاحي لترحيل رصيد المخزون',now());
      insert into journal_lines(entry_id,account_code,debit,credit) values
        (entry_id,'1200',stock_value,0),(entry_id,'3000',0,stock_value);
    end if;
  end loop;
end $$;

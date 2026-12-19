-- Tenant chart of accounts and minimal identity/role foundation.
create table if not exists accounts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  code text not null,
  name text not null,
  account_type text not null check (account_type in ('asset','liability','equity','revenue','expense')),
  active boolean not null default true,
  unique (tenant_id, code)
);
create table if not exists app_users (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  branch_id uuid references branches(id),
  username text not null,
  display_name text not null,
  password_hash text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id, username)
);
create table if not exists roles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  code text not null,
  name text not null,
  unique (tenant_id, code)
);
create table if not exists permissions (
  code text primary key,
  description text not null
);
create table if not exists role_permissions (
  role_id uuid not null references roles(id) on delete cascade,
  permission_code text not null references permissions(code),
  primary key (role_id, permission_code)
);
create table if not exists user_roles (
  user_id uuid not null references app_users(id) on delete cascade,
  role_id uuid not null references roles(id) on delete cascade,
  primary key (user_id, role_id)
);
insert into permissions(code,description) values
 ('pos.sell','إنشاء فواتير البيع'),('sales.view','عرض المبيعات'),('inventory.manage','إدارة المخزون'),
 ('products.manage','إدارة الأصناف'),('accounting.view','عرض الحسابات'),('accounting.post','ترحيل القيود'),
 ('users.manage','إدارة المستخدمين والصلاحيات'),('reports.view','عرض التقارير')
on conflict (code) do nothing;
insert into accounts(tenant_id,code,name,account_type)
select t.id, a.code, a.name, a.account_type
from tenants t cross join (values
 ('1000','الخزينة','asset'),('1100','العملاء','asset'),('1200','المخزون','asset'),
 ('4000','إيرادات المبيعات','revenue'),('5000','تكلفة البضاعة المباعة','expense')
) as a(code,name,account_type)
on conflict (tenant_id,code) do nothing;
insert into roles(tenant_id,code,name)
select t.id, r.code, r.name from tenants t cross join (values
 ('owner','مالك النظام'),('manager','مدير الفرع'),('cashier','كاشير')
) as r(code,name) on conflict (tenant_id,code) do nothing;
insert into role_permissions(role_id,permission_code)
select r.id,p.code from roles r cross join permissions p where r.code='owner'
on conflict do nothing;
insert into role_permissions(role_id,permission_code)
select r.id,p.code from roles r cross join permissions p
where r.code='manager' and p.code in ('pos.sell','sales.view','inventory.manage','products.manage','accounting.view','reports.view')
on conflict do nothing;
insert into role_permissions(role_id,permission_code)
select r.id,p.code from roles r cross join permissions p
where r.code='cashier' and p.code in ('pos.sell','sales.view')
on conflict do nothing;

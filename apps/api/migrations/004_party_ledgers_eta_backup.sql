-- Phase 7: customer/supplier subledgers, Egyptian Tax Authority document outbox,
-- and tax identity/classification metadata. This migration deliberately does not
-- submit documents to ETA or infer exemption treatment.

create table if not exists customers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  phone text,
  email text,
  tax_registration_number text,
  national_id text,
  address text,
  customer_type text not null default 'individual' check (customer_type in ('individual','business','government','foreign')),
  credit_limit numeric(14,2) not null default 0 check (credit_limit >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (tenant_id,id)
);
create index if not exists customers_tenant_name on customers(tenant_id, name);

alter table sales add column if not exists customer_id uuid;
do $$ begin
  if not exists (select 1 from pg_constraint where conname='sales_customer_tenant_fk') then
    alter table sales add constraint sales_customer_tenant_fk
      foreign key(tenant_id,customer_id) references customers(tenant_id,id);
  end if;
end $$;

alter table products add column if not exists eta_item_code text;
alter table products add column if not exists eta_item_code_type text check (eta_item_code_type in ('GS1','EGS') or eta_item_code_type is null);
alter table products add column if not exists tax_category_code text;
alter table tenants add column if not exists tax_registration_number text;
alter table tenants add column if not exists legal_name text;
alter table tenants add column if not exists eta_activity_code text;
alter table customers add column if not exists eta_party_type text check (eta_party_type in ('P','B','F') or eta_party_type is null);

create table if not exists party_ledger (
  id bigserial primary key,
  tenant_id uuid not null references tenants(id) on delete cascade,
  branch_id uuid not null references branches(id),
  party_type text not null check (party_type in ('customer','supplier')),
  customer_id uuid,
  supplier_id uuid,
  source_event_id uuid not null unique,
  document_id text not null,
  document_type text not null,
  description text not null,
  debit numeric(14,2) not null default 0 check (debit >= 0),
  credit numeric(14,2) not null default 0 check (credit >= 0),
  occurred_at timestamptz not null,
  created_at timestamptz not null default now(),
  check ((debit > 0 and credit = 0) or (credit > 0 and debit = 0)),
  check ((party_type='customer' and customer_id is not null and supplier_id is null) or
         (party_type='supplier' and supplier_id is not null and customer_id is null)),
  foreign key(tenant_id,customer_id) references customers(tenant_id,id),
  foreign key(tenant_id,supplier_id) references suppliers(tenant_id,id)
);
create index if not exists party_ledger_customer_date on party_ledger(tenant_id,customer_id,occurred_at,id) where party_type='customer';
create index if not exists party_ledger_supplier_date on party_ledger(tenant_id,supplier_id,occurred_at,id) where party_type='supplier';
create index if not exists party_ledger_branch_date on party_ledger(tenant_id,branch_id,occurred_at desc);

create table if not exists eta_document_queue (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  branch_id uuid not null references branches(id),
  internal_id text not null,
  document_kind text not null check (document_kind in ('invoice','receipt','credit_note','return_receipt')),
  source_document_id uuid not null,
  status text not null default 'needs_configuration' check (status in ('needs_configuration','needs_item_codes','ready_for_signing','signed','submitted','accepted','rejected','failed')),
  payload jsonb not null default '{}'::jsonb,
  signed_payload jsonb,
  submission_uuid text,
  eta_uuid text,
  eta_long_id text,
  error_code text,
  error_message text,
  attempt_count integer not null default 0,
  last_attempt_at timestamptz,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(tenant_id,document_kind,source_document_id)
);
create index if not exists eta_document_queue_status on eta_document_queue(tenant_id,status,created_at);

insert into permissions(code,description) values
 ('customers.manage','إدارة العملاء'),('parties.view','عرض أرصدة وكشوف العملاء والموردين'),
 ('parties.payment','تسجيل تحصيل أو سداد طرف'),('eta.documents.view','عرض مستندات الضرائب الإلكترونية'),
 ('eta.configure','تهيئة بيانات الربط الضريبي'),('audit.view','عرض سجل المراجعة')
on conflict(code) do nothing;
insert into role_permissions(role_id,permission_code)
select r.id,p.code from roles r cross join permissions p where r.code='owner'
on conflict do nothing;
insert into role_permissions(role_id,permission_code)
select r.id,p.code from roles r cross join permissions p
where r.code='manager' and p.code in ('customers.manage','parties.view','parties.payment','eta.documents.view','audit.view')
on conflict do nothing;

-- A minimal 14% standard VAT default is NOT forced on existing tenants.
-- Each tenant must consciously set and verify its tax policy and ETA profile.

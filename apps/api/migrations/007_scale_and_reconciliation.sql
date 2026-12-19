alter table products add column if not exists min_stock numeric(14,3) not null default 0 check(min_stock>=0);

create table if not exists scale_devices (
  id uuid primary key,
  tenant_id uuid not null references tenants(id) on delete cascade,
  branch_id uuid not null references branches(id) on delete cascade,
  device_id uuid references devices(id) on delete set null,
  name text not null,
  protocol text not null default 'tcp' check(protocol in ('tcp','manual')),
  host text,
  port integer check(port between 1 and 65535),
  unit_mode text not null default 'kg' check(unit_mode in ('kg','gram')),
  tare_kg numeric(14,6) not null default 0 check(tare_kg>=0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key(tenant_id,branch_id) references branches(tenant_id,id) on delete cascade
);
create unique index if not exists scale_devices_tenant_branch_name_uq on scale_devices(tenant_id,branch_id,lower(name));
create index if not exists scale_devices_tenant_branch_active on scale_devices(tenant_id,branch_id,active);

create table if not exists scale_reads (
  id bigserial primary key,
  tenant_id uuid not null references tenants(id) on delete cascade,
  branch_id uuid not null references branches(id) on delete cascade,
  scale_id uuid references scale_devices(id) on delete set null,
  device_id uuid references devices(id) on delete set null,
  weight_kg numeric(14,6) not null check(weight_kg>=0),
  stable boolean not null default false,
  source text not null default 'tcp' check(source in ('tcp','manual','unsafe')),
  created_at timestamptz not null default now(),
  foreign key(tenant_id,branch_id) references branches(tenant_id,id) on delete cascade
);
create index if not exists scale_reads_tenant_branch_created on scale_reads(tenant_id,branch_id,created_at desc);

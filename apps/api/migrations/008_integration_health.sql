create table if not exists integration_health (
  id bigserial primary key,
  tenant_id uuid not null references tenants(id) on delete cascade,
  integration_type text not null check(integration_type in ('eta','whatsapp','ecommerce','payment','printer','scale')),
  status text not null default 'unconfigured' check(status in ('unconfigured','configured','degraded','healthy','disabled')),
  details jsonb not null default '{}'::jsonb,
  checked_at timestamptz not null default now(),
  unique(tenant_id,integration_type)
);
create index if not exists integration_health_status on integration_health(tenant_id,status,checked_at desc);

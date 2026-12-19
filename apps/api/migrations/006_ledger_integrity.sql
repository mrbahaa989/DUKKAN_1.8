-- Phase 7: complete party statement rows and harden tenant/branch isolation.
-- Existing one-row statements remain line_no=1; sale/purchase events can now
-- record invoice plus the immediately settled amount without losing audit detail.

alter table party_ledger drop constraint if exists party_ledger_source_event_id_key;
alter table party_ledger add column if not exists line_no smallint not null default 1 check (line_no between 1 and 20);
create unique index if not exists party_ledger_source_event_line_uq
  on party_ledger(source_event_id,line_no);

-- Ensure ledger and ETA records cannot claim a branch belonging to another tenant.
do $$ begin
  if not exists (select 1 from pg_constraint where conname='party_ledger_tenant_branch_fk') then
    alter table party_ledger add constraint party_ledger_tenant_branch_fk
      foreign key(tenant_id,branch_id) references branches(tenant_id,id);
  end if;
  if not exists (select 1 from pg_constraint where conname='eta_queue_tenant_branch_fk') then
    alter table eta_document_queue add constraint eta_queue_tenant_branch_fk
      foreign key(tenant_id,branch_id) references branches(tenant_id,id);
  end if;
end $$;

create index if not exists eta_document_queue_branch_status
  on eta_document_queue(tenant_id,branch_id,status,created_at desc);

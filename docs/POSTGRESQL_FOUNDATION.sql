-- Dukkan PostgreSQL foundation (migration target; not yet used by the legacy JSON runtime).
-- Apply through versioned migrations only after backup and data reconciliation.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code varchar(32) NOT NULL UNIQUE,
  name varchar(160) NOT NULL,
  timezone varchar(80) NOT NULL DEFAULT 'Africa/Cairo',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS devices (
  id varchar(80) PRIMARY KEY,
  branch_id uuid REFERENCES branches(id),
  label varchar(120) NOT NULL DEFAULT '',
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid REFERENCES branches(id),
  sku varchar(100), barcode varchar(100), name varchar(200) NOT NULL,
  unit varchar(40) NOT NULL DEFAULT 'قطعة',
  cost numeric(18,4) NOT NULL DEFAULT 0 CHECK (cost >= 0),
  price numeric(18,4) NOT NULL DEFAULT 0 CHECK (price >= 0),
  active boolean NOT NULL DEFAULT true,
  version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch_id, sku), UNIQUE (branch_id, barcode)
);

CREATE TABLE IF NOT EXISTS stock_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES branches(id),
  product_id uuid NOT NULL REFERENCES products(id),
  source_type varchar(40) NOT NULL,
  source_id uuid NOT NULL,
  quantity_delta numeric(18,4) NOT NULL CHECK (quantity_delta <> 0),
  unit_cost numeric(18,4) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  occurred_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch_id, source_type, source_id, product_id)
);
CREATE INDEX IF NOT EXISTS stock_ledger_product_time_idx ON stock_ledger(branch_id, product_id, occurred_at);

CREATE TABLE IF NOT EXISTS sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES branches(id),
  sale_number bigint NOT NULL,
  device_id varchar(80) REFERENCES devices(id),
  subtotal numeric(18,2) NOT NULL CHECK (subtotal >= 0),
  discount numeric(18,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  tax numeric(18,2) NOT NULL DEFAULT 0 CHECK (tax >= 0),
  total numeric(18,2) NOT NULL CHECK (total >= 0),
  paid numeric(18,2) NOT NULL DEFAULT 0 CHECK (paid >= 0),
  status varchar(20) NOT NULL DEFAULT 'posted' CHECK (status IN ('draft','posted','void','refunded')),
  occurred_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch_id, sale_number)
);

CREATE TABLE IF NOT EXISTS journal_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES branches(id),
  entry_number bigint NOT NULL,
  source_type varchar(40) NOT NULL,
  source_id uuid NOT NULL,
  memo varchar(500) NOT NULL DEFAULT '',
  status varchar(20) NOT NULL DEFAULT 'posted' CHECK (status IN ('draft','posted','reversed')),
  occurred_at timestamptz NOT NULL,
  UNIQUE (branch_id, entry_number), UNIQUE (branch_id, source_type, source_id)
);
CREATE TABLE IF NOT EXISTS journal_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_entry_id uuid NOT NULL REFERENCES journal_entries(id) ON DELETE RESTRICT,
  account_code varchar(32) NOT NULL,
  debit numeric(18,2) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit numeric(18,2) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  CHECK (NOT (debit > 0 AND credit > 0)),
  CHECK (debit + credit > 0)
);

-- Idempotent sync inbox. Domain writes must be performed transactionally by the NestJS
-- application; this table alone is a transport inbox, not proof that an event was applied.
CREATE TABLE IF NOT EXISTS sync_events (
  event_id uuid PRIMARY KEY,
  device_id varchar(80) NOT NULL REFERENCES devices(id),
  device_sequence bigint NOT NULL CHECK (device_sequence > 0),
  branch_id uuid NOT NULL REFERENCES branches(id),
  entity_type varchar(40) NOT NULL,
  operation varchar(20) NOT NULL,
  entity_id varchar(100) NOT NULL,
  payload jsonb NOT NULL,
  payload_hash char(64) NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review','applied','conflict','rejected')),
  server_cursor bigserial UNIQUE,
  client_created_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  result jsonb,
  UNIQUE (device_id, device_sequence)
);
CREATE INDEX IF NOT EXISTS sync_events_branch_cursor_idx ON sync_events(branch_id, server_cursor);

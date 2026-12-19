# Dukkan platform migration — controlled delivery plan

## Target architecture

- Flutter client: one codebase for Android, desktop, and Web.
- NestJS + TypeScript API: authentication, authorization, domain services, validation, audit, and sync orchestration.
- PostgreSQL: authoritative multi-branch transactional data store.
- SQLite on each offline-capable device: local operational data and a durable outbox.
- Sync: at-least-once delivery, UUID event identity, per-device monotonic sequence, server cursor, idempotent inbox, explicit conflict state, and observable retry/error status.

## Migration rule

The existing Node.js/JSON application remains the compatibility runtime until the replacement passes parity tests. Do not run both systems as independent writers to production data. Import legacy JSON into a staging database, compare counts/totals/stock/account balances, then switch writes only after sign-off and rollback rehearsal.

## Sync protocol status

The current compatibility API exposes authenticated `/api/sync/push`, `/api/sync/pull`, and `/api/sync/status` endpoints. It validates event envelopes, caps batches and payload sizes, rejects duplicate sequences within a batch, deduplicates retried event UUIDs, and assigns monotonic server cursors. Events are intentionally marked `pending_review` and are **not applied to sales, stock, or accounting**. This prevents acknowledging an unimplemented domain mutation as if it had been committed. Current sync is owner-only and backed by the legacy JSON file; it is a protocol spike, not production multi-branch sync.

## Required implementation gates

1. Domain event handlers in NestJS with one PostgreSQL transaction per event: validate permissions, apply business mutation, write audit, write stock ledger/journal, mark inbox event applied.
2. Conflict rules per entity. Financial postings and stock movements are append-only/reversal-based; never last-write-wins. Master-data edits use optimistic versions and human-readable conflict review.
3. SQLite schema and migrations for local catalog/cache, pending outbox, applied cursor, and rejected/conflict queue. Persist before showing an offline sale as safely queued.
4. Branch/device authorization, secure device enrollment/revocation, encrypted transport, token rotation, and per-branch cursor filtering.
5. Flutter screens rebuilt against typed API contracts; responsive Web layout; Android camera/scanner and printer adapters.
6. Migration tooling with dry-run, checksums, reconciliation reports, backup, and rollback.
7. Release gates: unit, integration, contract, concurrency, offline/online, restore, security, and real hardware tests.

## PostgreSQL schema draft

`POSTGRESQL_FOUNDATION.sql` defines an initial relational foundation for branches, devices, products, stock ledger, sales, journals, journal lines, and an idempotent sync inbox. It is a draft migration target and is not connected to the current runtime. Additional tables, tenant isolation, indexes, row-level authorization, and constraints are required before production use.

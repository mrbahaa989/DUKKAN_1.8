# Dukkan ERP — implementation plan and acceptance gates

This plan separates verified work from hardware- and deployment-dependent work.

## Phase 1 — Stabilize the current application

- [x] Mount ERP handlers after authentication and before the legacy API fallback.
- [x] Ensure unknown API paths return 404 rather than a settings payload.
- [x] Restrict ERP administration endpoints to the owner until granular permissions exist.
- [x] Add authenticated API integration coverage for health, accounts, warehouses, parties, sales/purchases overview, and executive summary.
- [x] Correct the npm start command to use the actual root `server.js` entry point.
- [ ] Add request validation and consistent error contracts to every legacy endpoint.
- [ ] Add automated backup/restore and corrupted-data recovery tests.

## Phase 2 — Data and accounting integrity

- [ ] Define a normalized PostgreSQL schema and versioned migrations.
- [ ] Migrate products, sales, stock movements, parties, journals, warehouses, batches, shifts, and audit history with reconciliation reports.
- [ ] Make sale, purchase, return, transfer, and journal posting transactional and idempotent.
- [ ] Enforce balanced journals and reconcile inventory valuation against the general ledger.
- [ ] Add multi-tenant, branch, warehouse, user, role, and permission boundaries.

## Phase 3 — Offline-first operation

- [ ] Use a local durable database on each device.
- [ ] Record commands in an outbox with stable operation IDs and device IDs.
- [ ] Add server inbox deduplication, ordered synchronization, retry/backoff, and conflict queues.
- [ ] Define conflict policy for stock, price changes, customer balances, and invoice numbering.
- [ ] Test airplane-mode sales, app restarts, duplicate delivery, concurrent devices, and recovery.

## Phase 4 — POS and scale barcode

- [ ] Support configurable EAN-13 scale formats (prefix, PLU length, value field, decimals, check digit).
- [ ] Support both weight-encoded and price-encoded labels, with explicit product mapping.
- [ ] Validate the exact format against printed labels from the user's scale model.
- [ ] Add keyboard-wedge scanner and camera regression tests.
- [ ] Verify receipt and label printing on the target printer models.

## Phase 5 — Cross-platform UI

- [ ] Finalize responsive POS, inventory, purchasing, accounting, and reports workflows.
- [ ] Add accessible Arabic RTL and English LTR layouts.
- [ ] Package and test Windows and Android clients.
- [ ] Test barcode scanner, cash drawer, receipt printer, and scale on target hardware.

## Release acceptance

A release is not production-ready until all automated tests pass, database migration and restore are rehearsed, offline synchronization passes multi-device tests, permissions are verified, and the target hardware has been tested in person.

## معيار تجربة المستخدم الاحترافي

راجع `docs/UX_ACCEPTANCE.md`. لا تعتبر أي وحدة مكتملة قبل استيفاء معايير الشرح الذاتي، رسائل الخطأ القابلة للتصرف، التحقق من البيانات، سهولة المحاسبة، الإتاحة، واختبارات القبول المحددة هناك. أضيفت طبقة تحقق عربية عامة في `public/ux.js`؛ يلزم استكمال رسائل الأعمال المتخصصة والتحقق المقابل على الخادم لكل نموذج.

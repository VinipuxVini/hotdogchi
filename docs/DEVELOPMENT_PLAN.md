# Development Plan

## Stage 0 — Requirements and documentation (complete)

- [x] Record current owner decisions and remove conflicting debt/payment rules from current requirements.
- [x] Define architecture, schema, API, business logic, testing, and future Notifications boundary.

## Stage 1 — Foundation (complete)

- [x] NestJS, TypeScript, PostgreSQL, Prisma, configuration, migration, and DB connection.
- [x] Bootstrap first admin, login/logout, JWT sessions, password hashing, ADMIN/CASHIER guard, audit, validation, health, and Swagger.
- [x] React/Vite, protected routing, app shell, theme/localization foundation.
- [x] Docker Compose, Nginx, environment example, and startup instructions.

## Stage 2 — Catalog and ingredient inventory (complete)

- [x] Nested bilingual categories; products, prices, status, image upload, and dependencies.
- [x] Ingredient directory, minimum thresholds, low-stock and negative-balance display.
- [x] Recipe maintenance, compatible Decimal unit conversions, automatic cost recalculation, and admin override guard.
- [x] Opening stock, purchases/WAC, inventory counts, write-offs, usable ingredient receipts, and movement history.
- [x] Transactions, idempotency checks, audit records, and append-only stock-movement DB trigger.
- [x] Localized responsive frontend for Stage 2 routes.
- [x] Build the production backend image from current source; validate migration status, Compose health/Swagger, and isolated API/RBAC workflows.
- [x] Validate and decode uploaded PNG/JPEG/WebP images; reject corrupt, unsupported, executable, and over-limit files.
- [x] Verify active-state constraints, minimum-stock boundaries, idempotent operation retries, stale inventory counts, and concurrent stock updates.
- [x] Verify ADMIN/CASHIER browser workflows, logout/session handling, backend/frontend lint and builds, unit tests, Prisma validation/migration status, and Docker health.
- [x] Confirm Stage 1 authentication and role behavior remains functional. Integration/browser workflows were manually exercised against an isolated test schema.

## Stage 3 — POS, payments, cancellation, returns, offline sync

- [x] Initial POS screen/menu/cart, order history, and order/payment/cancellation/refund APIs implemented.
- [x] Server-side full cash/card close with atomic recipe stock consumption and order-time line snapshots implemented.
- [x] Password-confirmed cancellation, separate refund operation, and idempotent offline sync code implemented.
- [x] IndexedDB menu/pending-order persistence and service-worker app-shell caching implemented.
- [x] Apply and verify the additive Stage 3 migration on the Compose DB without resetting data.
- [ ] Add/run focused integration tests for payment, stock consumption, cancellation, refund, RBAC, idempotency, and concurrent requests.
- [ ] Verify authorized ADMIN/CASHIER browser scenarios and offline reload/reconnect, price-change, deactivation, and replay behavior.
- [ ] Complete review of partial/repeated refund behavior with the owner before final reporting.

Stage 3 remains in progress; implementation presence does not indicate completion. Do not start Stage 4 until the verification checklist passes and the owner questions are resolved or explicitly deferred.

## Stage 4 — Expenses, shifts, and financial reports

- [ ] Expenses and cash disbursements; distinguish procurement from operating expenses and COGS.
- [ ] Expected cash: opening cash + cash sales - cash expenses - cash disbursements - cash refunds - cash-paid purchases.
- [ ] Profit: sales revenue - COGS - operating expenses; report purchase, loss, count, and refund events separately.
- [ ] Date filters, detailed reports, and spreadsheet export.

## Stage 5 — Backups, polish, and deployment

- [ ] Daily/manual database backups, separate retention storage, restore/verification.
- [ ] Complete Uzbek/Russian copy, accessibility/responsive polish, operational deployment guide.

## Future only — Notifications / Telegram

Only with separate approval: dedicated Notifications integration for daily reports, shift summaries, low-stock warnings, important financial events, and multiple administrator Telegram IDs. No current bot, dependency, endpoint, credential setting, or message sender.

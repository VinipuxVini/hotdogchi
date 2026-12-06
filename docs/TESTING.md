# Testing Plan and Results

## Stage 2 verification — complete

- Prisma schema validation passed; all five migrations are up to date in the isolated verification schema. The production backend Docker image built successfully with `sharp`.
- Backend and frontend lint passed. Frontend lint reports six non-blocking React Fast Refresh warnings in the shared component module.
- Backend unit suite passed: 11 tests across four files. Backend and frontend production builds passed.
- Docker Compose PostgreSQL and API reported healthy; `/api/v1/health` returned `{"status":"ok","database":"ok"}`, PostgreSQL accepted connections, and frontend was running. Swagger and unauthenticated API guard checks passed.
- Isolated API checks passed for authentication/RBAC, catalog and recipe workflows, Decimal unit/cost behavior, image upload, stock operations, and idempotency. Verification used a separate PostgreSQL schema; the application's normal `public` schema was not reset or modified.
- Image endpoint accepted valid PNG, JPEG, and WebP files. It rejected corrupted/truncated images, ELF and SVG content, and files over the 5 MiB limit (413). Image decoding and PNG structure checks are covered by unit tests.
- Active-state checks confirmed that an ingredient used by an active recipe cannot be deactivated, inactive ingredients cannot be purchased, and a product cannot be reactivated while its recipe references an inactive ingredient. The API rejects invalid transitions; the UI excludes inactive products from new recipe selection.
- Minimum-stock checks covered balances above, equal to, and below the threshold, negative balances, and changing the threshold.
- Inventory checks covered stale counts, parallel counts, repeated confirmation, concurrent stock change, and duplicate start/confirmation. Stale or conflicting requests were rejected without double-applying a stock correction or losing a movement.
- Idempotency checks covered opening stock, purchases, write-offs, and returns. Replays with the same key and payload did not create another operation; reusing a key with changed input returned 409.
- Authenticated browser workflows passed for ADMIN and CASHIER: categories, product and image, ingredients, recipe create/edit and cost recalculation, purchases, inventory count, write-off, return, and movement history. The CASHIER role successfully performed permitted catalog and purchase actions.
- Logout returned to login after both a successful revocation (200) and an already-revoked session (401). No unexpected browser page errors occurred during the authenticated workflows; expected unauthenticated/expired-session 401 responses were observed.

The browser and API workflow checks are manual integration/smoke checks against isolated test data; the automated backend suite currently contains 11 unit tests. No production business data was added or removed.

## Stage 3 — POS, payments, and offline sync — verification pending

### Checks run in this work session

- Backend and frontend lint completed successfully; Oxlint reports existing non-blocking React Fast Refresh and POS hook warnings.
- Backend and frontend production builds passed after correcting frontend TypeScript errors in order timestamps, UUID state typing, and a missing loading translation.
- Backend unit tests passed: 11 tests in four files. There are not yet focused automated order/payment/offline integration tests.
- Prisma schema validation passed when supplied a placeholder `DATABASE_URL`; this validates the schema only and does not connect to a database.
- `docker compose up --build -d` completed. All six migrations, including `20261206225600_stage3_pos_offline`, are applied to the Compose `public` schema; Prisma reported the schema up to date. The migration is additive and no data-reset command was run.
- Running Compose services reported PostgreSQL and backend healthy, frontend running, `/api/v1/health` returned healthy, and Swagger listed the new order/offline routes.
- Authenticated ADMIN and temporary CASHIER browser sessions opened the POS, order history, and every Stage 2 page. Read-only navigation produced no console/page errors or failed API responses. No form was submitted and no product, ingredient, stock, order, or payment record was created.
- Uzbek and Russian Stage 2 pages rendered consistently; the light/dark theme toggle changed the page background as expected.
- Offline reload initially redirected to login because auth identity was not persisted. The frontend now stores only the signed-in user's non-secret profile locally, falls back to it only when the browser is offline, and keeps server auth authoritative online. After rebuild, the authenticated POS shell reopened offline with the cached menu (empty in this database). The service worker cache version was bumped and now includes same-origin `/uploads/` images.
- The temporary test CASHIER account was deactivated after testing.
- An isolated PostgreSQL schema was created, migrated, populated only with temporary test fixtures, and dropped after a real `OrdersService` smoke run. It verified that drafts do not consume stock; close creates one full cash/card payment and sale movement; retry does not duplicate payment or stock; offline sync uses cached price after product deactivation and replays without a second deduction; cancellation rejects a wrong password and preserves the order; refund replay creates one refund. It did not test route-level RBAC, parallel races, UI checkout, or all refund policy cases.

### Not yet verified

- Order creation/edit/close, cash/card payment, cancellation password confirmation, refund behavior, stock consumption, negative-stock warnings, and historical snapshots. These transactional flows were not submitted because the Compose database has no test catalog and creating fake business data was prohibited.
- Duplicate/replayed close, sync, refund, and concurrent order/stock requests.
- Offline queued-order persistence/sync and cached-price acceptance after price changes or product deactivation. The offline POS shell and empty cached menu were checked, but no order could be queued without test catalog records.
- Stage 3 migration health and rollback safety against an isolated DB after the exact migration state is confirmed.

Stage 3 must remain in progress until the integration and authorized browser checks pass. No Stage 3 production readiness is claimed.

## Remaining owner decisions

The following documented open questions do not block Stage 2 and remain unchanged:

- Returning finished products to stock.
- Cost policy when creating an ingredient without an actual cost.
- Product type classification.
- Detailed handling of partial and repeated refunds in a future stage.

## Later-stage scenarios

- Full cash OR full card payment; reject debt, mixed, partial payment.
- No stock effect on open orders; full recipe deduction at close, including negative stock warning.
- Idempotent offline order/payment sync with cached price and later-deactivated products.
- Immutable order-time COGS after recipe or ingredient cost changes.
- Password-plus-reason cancellation, separate refund, no automatic ingredient return.
- Procurement separate from operating expenses/COGS; correct cash-vs-card shift balance.
- Return corrections, losses, and count differences separately reported.
- No fake products, ingredients, orders, or sales in production seed.

## Data integrity and security

- Posted stock movement UPDATE/DELETE must fail at PostgreSQL level.
- Every stock source, balance change, movement, cost recalculation, and audit record commits or rolls back as one transaction.
- Duplicate idempotency keys cannot create duplicate operations; different request payload with a used key is rejected.
- Every stock delta reconciles `balanceBefore + quantityDelta = balanceAfter`.
- Decimal quantities and prices must not be rounded through JavaScript floating-point arithmetic.
- Validate DTOs and enforce authorization on backend routes, not only in the UI.

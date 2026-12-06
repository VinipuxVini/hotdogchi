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

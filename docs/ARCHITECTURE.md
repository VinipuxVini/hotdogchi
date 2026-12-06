# Architecture

## Current implementation

```text
Browser: React + TypeScript + Vite
  -> REST API: NestJS + TypeScript
  -> PostgreSQL: Prisma

Docker Compose: frontend, backend, PostgreSQL
Nginx: production frontend and API reverse proxy
Uploads: persistent Docker volume for catalog images
```

Stage 1 authentication, JWT sessions, ADMIN/CASHIER guards, audit foundation, health check, validation, and Swagger are reused. Stage 2 adds catalog and ingredient-inventory modules; POS, financial reporting, and Telegram are not implemented.

## Frontend

React Router, Tailwind CSS, TanStack Query, Zustand, shared forms/tables, Uzbek/Russian UI, and light/dark theme. Protected routes and role-aware controls improve UX only; the backend remains the authorization boundary. Catalog image uploads are limited to JPEG, PNG, and WebP signatures and 5 MB.

## Backend modules

- `AuthModule`, `PrismaModule`, audit, and health from Foundation.
- `CatalogModule`: nested categories, products, image upload, ingredients, recipe maintenance, and recipe-cost recalculation.
- `InventoryModule`: opening stock, purchases, counts, write-offs, usable-stock receipts, and stock history.
- Planned later modules: orders/POS, payments/returns/cancellations, expenses, shifts, reports, and backups.
- Future only: isolated `NotificationsModule`; no bot provider or Telegram dependency exists now.

## Authorization

`ADMIN` and `CASHIER` can access Stage 2 operational routes. Only an administrator may override recipe-derived product cost or remove a recipe to restore manual costing. Staff and system management remain administrator-only. Guards enforce permissions on the server.

## Stock and cost integrity

- Decimal/Numeric is used for quantity and monetary values; JSON represents Prisma decimals as strings.
- Unit conversion is restricted to compatible dimensions.
- Stock receipt/adjustment, source record, movement, cost recalculation, and audit event are written in a serializable transaction.
- Idempotency keys are bound to actor, operation type, and normalized request hash.
- Stock movements have an append-only PostgreSQL trigger; application APIs expose no movement edit/delete route.
- Image binaries are stored outside PostgreSQL in a persistent upload volume; product rows store their URL.
- Purchase records include cash/card method and are separately queryable. Operational expense/shift ledgers are future work.

## Deferred POS contract

The future offline queue stores the last downloaded menu, immutable cached prices, a unique client order ID, and a full cash/card tender in browser storage. Sync is automatic and idempotent. Server sync accepts the original item snapshot despite later product deactivation, records the cashier-attested payment, snapshots COGS, and deducts stock for a closed order. No payment gateway is implied.

## API conventions

Routes use `/api/v1`; request DTOs are validated with a whitelist and unknown fields rejected. UUIDs identify resources, timestamps are ISO-8601, and decimal values are represented as strings. Swagger is served at `/api/v1/docs`.

## Future Notifications boundary

Future notification delivery must be separate from transactional modules and support daily reports, shift summaries, low-stock warnings, important financial alerts, and multiple administrator Telegram IDs. It must not repeat a business transaction. No Telegram API, setting, token, endpoint, or SDK is included in current scope. Future secrets use environment variables or an approved secret manager.

# Hotdogchi POS

Hotdogchi is a web-based point-of-sale and cafe operations system. Stage 1 Foundation and Stage 2 catalog and ingredient-inventory workflows are complete. Stage 3 POS, orders, payments, and offline sync have been started but are not yet verified or marked complete.

## Documentation

- [Project context](docs/PROJECT_CONTEXT.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Database schema](docs/DATABASE_SCHEMA.md)
- [Current API](docs/API.md)
- [Business logic](docs/BUSINESS_LOGIC.md)
- [Development plan](docs/DEVELOPMENT_PLAN.md)
- [Open questions](docs/OPEN_QUESTIONS.md)
- [Testing plan and results](docs/TESTING.md)

The later owner decisions recorded in `docs/PROJECT_CONTEXT.md` take precedence over older clauses in the original Russian requirements and prompt files.

## Run with Docker Compose

Requirements: Node.js 24+, npm, and Docker Compose.

1. Copy `.env.example` to `.env`; replace the sample database password, JWT secret, and one-time bootstrap secret with distinct random values. `.env` is ignored by Git.
2. Start the stack with `docker compose up --build`.
3. Open the frontend at `http://localhost:8080`, API at `http://localhost:3000/api/v1`, and Swagger at `http://localhost:3000/api/v1/docs`.
4. Bootstrap the first administrator once using the documented `POST /api/v1/auth/bootstrap-admin` flow and `BOOTSTRAP_ADMIN_SECRET`, then sign in. Do not put credentials in source control or logs.

Compose waits for PostgreSQL readiness, applies Prisma migrations, and seeds only the structural ADMIN/CASHIER roles. It does not seed products, ingredients, or sales. Product images are persisted in the `catalog_uploads` volume.

For local development with PostgreSQL available, run `npm install`, `npm run db:generate`, `npm run db:migrate`, and `npm run db:seed`, then run `npm run dev:backend` and `npm run dev:frontend` in separate terminals.

## Current scope

Implemented: authentication/RBAC/audit foundation, category and product management, recipe costing, ingredient balances, purchase receipts, opening stock, inventory counts, write-offs, usable-ingredient returns, stock movement history, and initial POS/order/offline-sync workflows.

Stage 3 is in progress. Do not rely on POS/orders/payments or offline synchronization in production until the pending migration, authenticated browser flows, integration checks, and offline/replay checks are completed.

Not implemented: operational expenses, shifts, financial reports, finished-product inventory, employee management UI, and Notifications/Telegram. The unresolved partial/repeated refund policy remains in [open questions](docs/OPEN_QUESTIONS.md).

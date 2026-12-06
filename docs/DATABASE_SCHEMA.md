# Database Schema

This describes the Prisma schema currently implemented in `backend/prisma/schema.prisma`. Stage 1 and Stage 2 are complete; the additive Stage 3 POS migration is applied to the Compose `public` schema, but its workflows have not yet passed end-to-end verification.

## Conventions and integrity

- PostgreSQL UUID identifiers and UTC timestamps.
- `Decimal` fields map to PostgreSQL `NUMERIC`; the API serializes decimals as strings.
- Source operation, actor, timestamp, and idempotency key connect stock workflows.
- Stock mutations update the ingredient balance and append a stock movement atomically.
- `stock_movements` has a PostgreSQL trigger that rejects UPDATE and DELETE. There is no API to edit or delete confirmed operations.
- Authentication secrets and password hashes are never copied into audit data.

## Foundation models

- `Role`: unique `ADMIN` or `CASHIER`.
- `User`: role FK, name, unique email, password hash, active state, login and timestamps.
- `AuthSession`: JWT session ID, user FK, expiry and revocation timestamps.
- `AuditLog`: actor, action, entity type/ID, redacted before/after JSON, reason, timestamp.

## Catalog models

- `Category`: optional self-referencing parent, Uzbek/Russian names, optional image URL, sort order, active state, timestamps. Parent deletion is restricted; category deletion checks child/product dependencies.
- `Product`: category FK, Uzbek/Russian names, optional image URL, `salePrice NUMERIC(12,2)`, `costPrice NUMERIC(14,4)`, type, unit, active state, timestamps. Deactivate rather than delete products.
- `Ingredient`: Uzbek/Russian names, unit, `quantityOnHand NUMERIC(16,6)`, WAC and last-known unit cost `NUMERIC(16,6)`, cost-estimate flag, minimum stock, opening-stock-recorded flag, active state, timestamps.
- `Recipe`: unique product FK and timestamps.
- `RecipeItem`: recipe and ingredient FKs, positive decimal quantity, unit; one ingredient per recipe.

Product types are currently `FOOD`, `DRINK`, `GOODS`, and `OTHER`. Units are `PIECE`, `GRAM`, `KILOGRAM`, `MILLILITER`, and `LITER`. Conversion is allowed only within count, mass, or volume; mass/volume canonical ratios are 1000:1.

## Stock operations

- `StockOperation`: type, actor FK, occurred-at, comment, unique idempotency key, request hash, created-at. Operation types: initial stock, purchase, count, write-off, usable-stock return, and reserved sale consumption.
- `StockMovement`: operation and ingredient FKs, movement type, canonical unit, signed quantity delta, balance before/after, unit cost, total cost, created-at. Movement types include initial stock, purchase, sale consumption, write-off, count surplus/shortage, and return-to-stock. `(operationId, ingredientId)` is unique.
- `Purchase`: unique operation FK, payment method, total amount, purchased-at.
- `PurchaseItem`: purchase/ingredient FKs, quantity and unit, unit price, line total.
- `StockWriteOff`: unique operation FK, ingredient, quantity/unit, reason, performed-at. Its valued loss is preserved on the linked stock movement.
- `ReturnStockReceipt`: unique operation FK, ingredient, quantity/unit, reason, received-at. Current model supports ingredients, not finished-product stock.
- `InventoryCount`: optional unique start idempotency key, request hash, draft/confirmed status, creator/confirmer FKs, optional unique stock-operation FK, count/confirmation timestamps.
- `InventoryCountItem`: unique count/ingredient pair, accounted/actual/difference quantities, unit-cost snapshot.

Purchases and counts include associated actor and movements through their `StockOperation`. Inventory balances may become negative. A count confirmation rejects stale accounted balances and records only non-zero differences as stock movements.

## POS and offline order models — Stage 3 in progress

- `Order`: unique order number and client UUID, request hash, source (`ONLINE`/`OFFLINE`), type (`DINE_IN`/`TAKEAWAY`), optional table number, status (`OPEN`/`CLOSED`/`CANCELLED`), total, creator/closer, optional offline-menu snapshot, and timestamps.
- `OrderItem`: product FK plus Uzbek/Russian name, quantity/unit, sale price/line total, and cost/line-cost snapshots. The product FK is retained, while the localized name/price/cost fields preserve the order-time record.
- `Payment`: one-to-one order relation, actor, method, amount, paid-at timestamp, unique idempotency key, and request hash. The service requires full payment on close.
- `OrderCancellation`: one-to-one order relation with actor, reason, and timestamp.
- `OrderRefund`: actor, cash/card method, amount, reason, timestamp, unique idempotency key, and request hash. Current service caps cumulative refunds at the payment amount; owner policy for partial/repeated refunds remains unresolved.
- `OfflineMenuSnapshot`: actor-owned immutable JSON menu/recipe/cost snapshot used to synchronize queued offline orders.
- `StockOperation.orderId`: nullable unique link from sale-consumption operation to its order; sale stock and payment are written in the order-closing transaction.

The Stage 3 migration adds these enums/tables/indexes/foreign keys and a nullable order link. It is additive, contains no data-reset statements, and is applied in the current Compose database. Validate production backups/deployment separately before any external production rollout.

## Costing behavior

Purchase WAC for nonnegative prior balance:

`(old quantity × old WAC + received quantity × actual receipt unit cost) / resulting quantity`

When prior balance is negative, it is not included in the weighted formula. Keep the last valid unit cost while balance remains negative or reaches zero; when a receipt leaves a positive remainder, use the incoming receipt price for that remainder. An initial cost estimate is not stock and is replaced by the first actual opening-stock or purchase cost.

Recipe-derived product cost updates when the recipe or ingredient cost changes. Without a recipe, `Product.costPrice` is manually set. Stage 3 order lines now include sale-time cost snapshots; their end-to-end integrity is not yet verified.

## Future schema, not implemented

Later finance stages need expenses, cash disbursements, shifts, reportable financial events, and backup metadata. These are not tables in the current Prisma schema. No debt, debtor, debt-repayment, mixed-payment, or partial-payment tables are planned.

Telegram settings, bot tokens, and notification delivery records are also absent. Future notification secrets must be environment-provided or stored in an approved secrets manager.

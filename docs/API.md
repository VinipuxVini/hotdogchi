
# API

The API uses `/api/v1`. Swagger/OpenAPI is available at `/api/v1/docs`. Catalog, inventory, and order routes require JWT authentication and `ADMIN` or `CASHIER`. The backend validates DTOs and rejects unknown properties. Stage 3 routes are implemented but remain under verification; do not treat them as production-ready yet.

## Foundation

- `GET /health` — API and PostgreSQL readiness.
- `POST /auth/bootstrap-admin` — one-time first-admin setup guarded by the bootstrap secret.
- `POST /auth/login` — authenticate and issue a server-revocable JWT session.
- `POST /auth/logout` — revoke current session.
- `GET /auth/me` — current user and role.

## Categories

- `GET /categories` — paginated; optional `search`, `active`, `page`, `pageSize`.
- `POST /categories` — create localized category with optional `parentId`, `sortOrder`, `active`.
- `PATCH /categories/:id` — update supported fields.
- `DELETE /categories/:id` — physically remove only if it has no child categories or products; otherwise `409`.

## Products and recipes

- `GET /products` — paginated; optional `search`, `active`, `categoryId`.
- `POST /products` — create with category, bilingual names, sale/cost prices, type, unit, and active state.
- `PATCH /products/:id` — update product fields. A cashier cannot set recipe-derived cost.
- `DELETE /products/:id` — deactivate; preserves product identity.
- `PUT /products/:id/recipe` — replace recipe items and recalculate cost. Empty items remove a recipe and require manual cost; only ADMIN may do that for a product that already has a recipe.
- `POST /products/:id/image` — multipart field `image`; accepts fully decodable JPEG/PNG/WebP content (not trusted client MIME alone), enforces a 5 MiB limit, and rejects malformed or unsupported files.

## Ingredients

- `GET /ingredients` — paginated with `isLowStock`; optional `search`, `active`.
- `POST /ingredients` — create ingredient, unit, initial unit-cost estimate, minimum stock, and active state. The estimate does not add stock.
- `PATCH /ingredients/:id` — update names, minimum threshold, active state, or an unused estimate. Unit cannot change after recipe or stock use.
- `DELETE /ingredients/:id` — deactivate; active recipes must first stop using the ingredient.

## Inventory

All stock-posting routes require a unique `Idempotency-Key` header. Replaying a key with the same actor/type/payload returns the recorded operation; reusing it for different input returns `409`.

- `POST /inventory/opening-stock` — record initial quantity/unit cost. One opening receipt per ingredient, before any other stock movement.
- `POST /inventory/purchases` — atomically record purchase, payment method, item receipts, stock movements, and WAC.
- `GET /inventory/purchases` — paginated purchase history; optional date range and ingredient-name search.
- `POST /inventory/write-offs` — record quantity/reason/comment and valued stock loss.
- `POST /inventory/returns` — explicitly receive usable ingredient stock; no automatic return on order cancellation.
- `POST /inventory/counts` — create draft count with current accounted balances.
- `GET /inventory/counts` — paginated counts and item details.
- `PATCH /inventory/counts/:countId/items/:itemId` — record actual quantity.
- `POST /inventory/counts/:countId/confirm` — confirm all entered quantities, reject stale balances, and apply count differences atomically.
- `GET /inventory/movements` — paginated immutable movement history; optional ingredient, type, date, and name search filters.

For paginated list endpoints, response shape is `{ data, page, pageSize, total }`. Decimal values are JSON strings. Stock-operation dates are ISO-8601.

## Orders, payments, returns, and offline sync — Stage 3 in progress

- `GET /offline/menu` — return active categories/products and the server-stored snapshot ID for the current administrator/cashier.
- `POST /offline/orders/sync` — synchronize a closed offline order using `clientId`, `snapshotId`, order type/table, product IDs/quantities, payment method, and client close time. The server obtains prices, costs, and recipe details from the stored snapshot; retries with the same payload are idempotent.
- `GET /orders` — paginated history with optional `search`, `status`, `type`, `paymentMethod`, `from`, and `to`.
- `POST /orders` — create an editable online order using a unique client UUID and product IDs/quantities.
- `GET /orders/:id` — retrieve order, payment, cancellation, and refund details.
- `PATCH /orders/:id/items` — replace lines on an open online order.
- `PATCH /orders/:id/type` — update an open order's type/table number.
- `POST /orders/:id/close` — accept one full cash/card payment and deduct recipe stock atomically. Requires `Idempotency-Key`.
- `POST /orders/:id/cancel` — cancel a closed order after current-password confirmation and a reason.
- `POST /orders/:id/refunds` — record a separate cash/card refund with amount and reason. Requires `Idempotency-Key`.

The order endpoints retain history and do not support debt, split tender, or partial payment. Offline orders preserve the downloaded menu price and are allowed to sync if a product was deactivated after the menu snapshot. The precise policy for partial/repeated refunds remains an owner decision; current code caps cumulative refunds at the original payment amount. Stage 3 API behavior, role flows, replay/concurrency, and offline recovery are not yet fully verified.

## Deferred routes

Finished-product inventory, operational expenses, shifts, financial reports, and backups are not implemented. Telegram has no endpoint or credentials setting; it is a future Notifications extension only.

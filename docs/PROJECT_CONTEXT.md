# Project Context

## Status and precedence

Stage 1 Foundation is complete. Stage 2 Catalog and Ingredient Inventory is implemented and being verified; it is not marked complete until principal functional, integration, and regression checks pass. The original `ТЕХНИЧЕСКОЕ ЗАДАНИЕ.md` and `prompt for agent.md` contain superseded clauses; this file records the current owner-approved requirements and prevails.

Do not implement POS, sales, payment collection, expenses, shifts, financial reports, or Telegram as part of Stage 2.

## Approved product and payment rules

- Orders are table or takeaway. There are no discounts or service charges.
- A closed order is paid in full using either cash or card. No debt, debtor management, partial payment, or mixed tender.
- Open orders may be edited; closed orders may not.
- Cashiers can use all operational features, including products, categories, recipes, prices, stock, purchasing, counts, write-offs, expenses, shifts, reports, and cancellation. Only administrators manage staff/system settings and may override recipe-calculated cost.
- Cancellation of a closed order requires the current user's password again and a reason. Preserve the order and audit trail.
- Refund is a separate cash/card operation. Do not automatically restore ingredients; usable items require a separate stock receipt.

## Approved costs and finance

- Net profit = sales revenue - COGS - operating expenses.
- Procurement is recorded and reported separately; never count a purchase again as an operating expense or COGS. Cash procurement is a separate physical-cash outflow; card procurement does not affect cash.
- Recipe cost uses normalized ingredient quantities and weighted-average ingredient costs. Products without recipes use manual cost. An administrator may override recipe cost; the next recipe/cost-driven automatic recalculation replaces that override.
- Snapshot order-line COGS at close so later recipe/cost changes cannot rewrite history.
- Write-offs and count shortages/surpluses are separate losses/adjustments, not ordinary operating expenses.
- Beginning stock is manually entered with its actual unit purchase cost. Count differences use current weighted-average cost.
- If prior stock is negative, do not blend the negative quantity into WAC. Carry forward the last valid cost; if unavailable, use actual receipt cost. A positive remainder after clearing negative stock takes the current receipt cost.

## Approved stock rules

- Stock is deducted only when an order closes (or when a closed offline order synchronizes). Editing an open order has no stock effect.
- Insufficient ingredients warn but do not prevent sale; deduct the full recipe quantity and allow/display negative balances.
- Cashier and administrator may count inventory and set each ingredient's manually managed minimum-stock threshold. Warn when the balance reaches or falls below it.
- Initial stock, purchases, inventory adjustments, write-offs, and usable returns are separately traceable operations. Confirmed movement history is append-only.
- Quantities and costs use Decimal/Numeric values. Supported units are PIECE, GRAM, KILOGRAM, MILLILITER, and LITER; only mass and volume convert, at 1000:1.

## Offline POS contract (future Stage 3)

Keep the last downloaded menu available; persist closed orders and their full local cash/card tender across reloads, retain the cached prices, and automatically sync unique client order IDs. Server sync is idempotent and accepts the original item snapshot even if a product was later deactivated. The server persists the cashier-recorded tender and deducts recipe stock after sync. Local card tender is not external acquirer authorization.

## Roles and security

- `ADMIN`: all actions, including system configuration and employee/account management.
- `CASHIER`: all operational actions.
- Backend authorization is authoritative. Passwords are hashed; API secrets are environment-provided; requests are validated; important actions are audited.

## Other approved version 1 requirements (later stages)

- Uzbek Latin is the default language; Russian is also supported. Preserve Uzbek characters and apostrophe variants in input/display/storage and normalize variants for search.
- Provide a responsive desktop-first cashier experience, light/dark themes, and accessible localized UI.
- Dashboard targets sales, order count, profit, COGS, cash/card totals, inventory/low stock, latest orders, and current shift.
- Reports target sales, profitability, costs, cash/card, inventory including negative balances, purchases, losses/count differences, shifts, returns, refunds, and cancellations; include date filters, detail views, and Excel export.
- Expense categories include rent, utilities, household, salary, purchases, and other. Personal cashier purchases may be ordinary expenses; inventory procurement must not be double-counted.
- Daily and manual PostgreSQL backups must support multiple retained copies, restore/verification, and storage separate from the live database.
- Delivery, reservations, printing, discounts, service charge, supplier directory, payroll module, and a mobile app remain outside version 1.

## Notifications

Telegram Bot is a future extension only, outside version 1 and current work. Preserve a separate Notifications module boundary for future daily reports, shift summaries, low-stock warnings, and important financial alerts to multiple administrator Telegram IDs. Add no Telegram dependency, token setting, endpoint, or delivery implementation now. Future secrets belong in environment variables or an approved secrets manager.

## Stage 2 implementation notes

- Product types currently use `FOOD`, `DRINK`, `GOODS`, and `OTHER` as an implementation default.
- An ingredient may be created with a unit-cost estimate without creating stock. Actual opening stock or a purchase replaces the estimate. Validate whether requiring this estimate during ingredient setup is the preferred operational flow.
- Current `RETURN_TO_STOCK` records accept tracked ingredients only; finished-product stock needs a separate model if required.

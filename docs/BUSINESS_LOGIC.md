# Business Logic

Owner-approved requirements are authoritative. Stage 1 and Stage 2 are complete. Stage 3 order/POS workflows are implemented in part and remain under verification; this document records both intended rules and current boundaries.

## Payments and orders (Stage 3 in progress)

- Orders are table or takeaway, with no discount or service charge.
- Open orders may be edited; closed orders may not.
- Close with exactly one full cash or card payment. The service calculates the amount and recipe stock server-side in one transaction. Debt, debtor, repayment, partial payment, and mixed payment are excluded.
- Deduct recipe ingredients only at close. For a closed offline order, deduct after idempotent server sync. Negative stock is permitted and returned as a warning.
- Preserve product name, quantity, sale price, and cost snapshots. Offline orders use the last downloaded menu snapshot and accept products that were deactivated after download.
- IndexedDB stores the last downloaded menu and pending orders across browser reloads; reconnect triggers synchronization. Duplicate sync uses the unique client UUID and does not create a second payment or stock operation.
- The browser stores only the signed-in user's non-secret profile locally so the POS shell can reopen while offline; server authentication remains authoritative whenever the network is available.
- The current POS and API implementation has not completed authenticated browser, offline/reconnect, price-change, deactivation, duplicate-request, or migration verification.

## Cancellation and refunds (future POS)

- Cashier or admin cancellation of a closed order requires current-password reauthentication and a reason.
- Preserve original order and audit history. Cancellation changes status; full finance/reporting corrections are deferred until the finance stage.
- Record money refund as a separate cash/card operation with amount and source.
- Do not automatically restore recipe ingredients. Accept usable returned stock only through a separate stock receipt.
- Keep original COGS unless goods are separately received into tracked stock. Current code caps cumulative refunds at the original payment amount. The owner has not decided the detailed policy for partial/repeated refunds; do not treat the current cap as a settled business rule.

## Product and recipe costing (Stage 2)

- Products have bilingual names, category, price, type, unit, status, timestamps, and optional image.
- A recipe cost is the sum of converted recipe quantities multiplied by each ingredient's current WAC.
- Products without recipes use a manually entered cost. ADMIN may override a recipe-derived cost. Any subsequent recipe/ingredient-cost recalculation replaces the override.
- A newly created ingredient can have an estimated unit cost without stock; actual opening stock or purchase establishes actual cost and replaces the estimate.
- Closed order lines snapshot unit and total COGS; later price, recipe, or ingredient changes must not rewrite history. End-to-end snapshot verification remains pending.

## Units and inventory

- Store quantity and unit cost as Decimal values.
- Convert kg↔g and l↔ml by 1000:1. Reject incompatible dimensions; pieces do not convert to mass or volume.
- Purchases, opening stock, write-offs, counts, and returns are separate immutable stock operations with actor, timestamp, audit, and movement history.
- Opening stock uses manually entered quantity and actual unit cost; record it once before other movement for that ingredient.
- Purchase WAC when the prior balance is nonnegative: `(old quantity × old WAC + receipt quantity × receipt unit cost) / resulting quantity`.
- For a negative prior balance, do not blend negative quantity: retain last valid unit cost while still negative/zero; use current receipt price for a positive remainder. If no valid cost exists, use actual receipt cost.
- An inventory count snapshots accounted balances. User enters actual quantities; confirmation rejects any ingredient whose balance changed while counting. Value nonzero shortage/surplus at current WAC and report separately from operating expenses.
- Write-off loss value uses current WAC. A usable return increases ingredient stock at current WAC. Neither is an ordinary operating expense in the profit formula.
- Stock may be negative. Sales are not blocked by insufficient stock; Stage 2 exposes the negative balance and warning. Minimum stock is per ingredient; warn when quantity is at or below threshold.

## Purchases and finance

- A purchase creates a separate procurement record, payment method, and stock receipt in one transaction. Procurement is not operating expense or COGS.
- Cash-paid purchases remain a separate cash outflow in future shift reconciliation; card purchases do not affect physical cash.
- Expense categories include rent, utilities, household, salary, purchases, and other. Personal cashier purchases may be recorded as ordinary expenses; inventory procurement is never recorded as an operating expense a second time.
- Future net profit = sales revenue - COGS - operating expenses.
- Future expected cash = opening cash + cash sales - cash expenses - cash disbursements - cash refunds - cash-paid inventory purchases. There is no debt collection component.

## Roles and audit

- ADMIN manages employees/system settings and can override recipe-derived cost.
- CASHIER and ADMIN can use every operational feature.
- Important catalog and stock mutations are audited with actor and operation details. Posted stock movements are append-only.

## Notifications future scope

No notification is sent in Stage 2. A future isolated Notifications module may deliver daily reports, shift summaries, low-stock warnings, and important financial alerts to multiple administrator Telegram IDs; do not make current transactional operations depend on Telegram.

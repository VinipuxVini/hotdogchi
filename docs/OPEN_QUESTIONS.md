# Open Questions

No unresolved owner decision blocks Stage 2 implementation. The owner has already resolved negative-stock costing, opening valuation, inventory-count valuation, purchase reporting, historical COGS, offline prices/payment, and eligible-stock returns; these must not be re-asked.

Stage 3 implementation is in progress and remains under verification. The existing owner decisions below remain open; do not infer answers from current provisional code behavior or mark Stage 3 complete until verification and owner review are complete.

## Validate before production or the dependent stage

1. **Finished-product returns:** the current stock receipt handles tracked ingredients only. Decide whether finished products require their own balance model before implementing finished-product return-to-stock.
2. **Ingredient cost estimate setup:** current setup permits an estimated cost without adding quantity and replaces it on the first actual opening-stock receipt or purchase. Validate whether staff should be required to enter an estimate at ingredient creation.
3. **Product type taxonomy:** current values are `FOOD`, `DRINK`, `GOODS`, `OTHER`; confirm or adjust before catalog rollout if these do not fit the shop's inventory.
4. **Returns/cancellation analytics:** current owner rule is separate revenue correction and cash/card refund, with original COGS retained unless usable goods are separately received. Confirm detailed handling of partial/multiple returns when building Stage 3 financial reporting.

## Already decided

- No debt, debtor, repayment, split tender, partial payment, or mixed payment.
- Full cash-or-card payment only; cashier has all operational access; system/staff settings are admin-only.
- Closed-order cancellation requires password re-entry and reason; refund is a separate operation; no automatic ingredient return.
- Stock deduction occurs only on close/synced closed order; insufficient stock does not block sale; negative balances are allowed.
- Cashier/admin may count inventory and configure minimums; count differences use current WAC.
- Initial stock uses actual entered quantity/cost; procurement is separate from expense/COGS.
- Negative-balance receipt valuation, immutable sale-time cost snapshots, and offline sync/payment rules are recorded in `PROJECT_CONTEXT.md`.
- Telegram is future-only, with no current dependency, endpoint, token setting, or delivery.

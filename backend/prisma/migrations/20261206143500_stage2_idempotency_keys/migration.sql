ALTER TABLE "stock_operations"
ADD COLUMN "request_hash" CHAR(64) NOT NULL DEFAULT '';

ALTER TABLE "inventory_counts"
ADD COLUMN "idempotency_key" VARCHAR(100),
ADD COLUMN "request_hash" CHAR(64) NOT NULL DEFAULT '';

CREATE UNIQUE INDEX "inventory_counts_idempotency_key_key"
ON "inventory_counts"("idempotency_key");

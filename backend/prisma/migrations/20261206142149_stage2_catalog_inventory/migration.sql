-- CreateEnum
CREATE TYPE "MeasurementUnit" AS ENUM ('PIECE', 'GRAM', 'KILOGRAM', 'MILLILITER', 'LITER');

-- CreateEnum
CREATE TYPE "ProductType" AS ENUM ('FOOD', 'DRINK', 'GOODS', 'OTHER');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'CARD');

-- CreateEnum
CREATE TYPE "StockOperationType" AS ENUM ('INITIAL_STOCK', 'PURCHASE', 'INVENTORY_COUNT', 'WRITE_OFF', 'RETURN_TO_STOCK', 'SALE_CONSUMPTION');

-- CreateEnum
CREATE TYPE "StockMovementType" AS ENUM ('INITIAL_STOCK', 'PURCHASE', 'SALE_CONSUMPTION', 'WRITE_OFF', 'INVENTORY_SURPLUS', 'INVENTORY_SHORTAGE', 'RETURN_TO_STOCK');

-- CreateEnum
CREATE TYPE "WriteOffReason" AS ENUM ('SPOILAGE', 'EXPIRATION', 'LOSS', 'OTHER');

-- CreateEnum
CREATE TYPE "InventoryCountStatus" AS ENUM ('DRAFT', 'CONFIRMED');

-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL,
    "parent_id" UUID,
    "name_uz" VARCHAR(120) NOT NULL,
    "name_ru" VARCHAR(120) NOT NULL,
    "image_url" VARCHAR(500),
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "name_uz" VARCHAR(160) NOT NULL,
    "name_ru" VARCHAR(160) NOT NULL,
    "image_url" VARCHAR(500),
    "sale_price" DECIMAL(12,2) NOT NULL,
    "cost_price" DECIMAL(14,4) NOT NULL,
    "type" "ProductType" NOT NULL,
    "unit" "MeasurementUnit" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ingredients" (
    "id" UUID NOT NULL,
    "name_uz" VARCHAR(160) NOT NULL,
    "name_ru" VARCHAR(160) NOT NULL,
    "unit" "MeasurementUnit" NOT NULL,
    "quantity_on_hand" DECIMAL(16,6) NOT NULL DEFAULT 0,
    "weighted_average_cost" DECIMAL(16,6),
    "last_known_unit_cost" DECIMAL(16,6),
    "minimum_stock" DECIMAL(16,6) NOT NULL DEFAULT 0,
    "opening_stock_recorded" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ingredients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recipes" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "recipes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recipe_items" (
    "id" UUID NOT NULL,
    "recipe_id" UUID NOT NULL,
    "ingredient_id" UUID NOT NULL,
    "quantity" DECIMAL(16,6) NOT NULL,
    "unit" "MeasurementUnit" NOT NULL,

    CONSTRAINT "recipe_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_operations" (
    "id" UUID NOT NULL,
    "type" "StockOperationType" NOT NULL,
    "actor_id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "comment" TEXT,
    "idempotency_key" VARCHAR(100) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_operations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL,
    "operation_id" UUID NOT NULL,
    "ingredient_id" UUID NOT NULL,
    "type" "StockMovementType" NOT NULL,
    "unit" "MeasurementUnit" NOT NULL,
    "quantity_delta" DECIMAL(16,6) NOT NULL,
    "balance_before" DECIMAL(16,6) NOT NULL,
    "balance_after" DECIMAL(16,6) NOT NULL,
    "unit_cost" DECIMAL(16,6) NOT NULL,
    "total_cost" DECIMAL(16,4) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchases" (
    "id" UUID NOT NULL,
    "operation_id" UUID NOT NULL,
    "payment_method" "PaymentMethod" NOT NULL,
    "total_amount" DECIMAL(14,2) NOT NULL,
    "purchased_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_items" (
    "id" UUID NOT NULL,
    "purchase_id" UUID NOT NULL,
    "ingredient_id" UUID NOT NULL,
    "quantity" DECIMAL(16,6) NOT NULL,
    "unit" "MeasurementUnit" NOT NULL,
    "unit_price" DECIMAL(16,6) NOT NULL,
    "total_amount" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "purchase_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_write_offs" (
    "id" UUID NOT NULL,
    "operation_id" UUID NOT NULL,
    "ingredient_id" UUID NOT NULL,
    "quantity" DECIMAL(16,6) NOT NULL,
    "unit" "MeasurementUnit" NOT NULL,
    "reason" "WriteOffReason" NOT NULL,
    "performed_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "stock_write_offs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "return_stock_receipts" (
    "id" UUID NOT NULL,
    "operation_id" UUID NOT NULL,
    "ingredient_id" UUID NOT NULL,
    "quantity" DECIMAL(16,6) NOT NULL,
    "unit" "MeasurementUnit" NOT NULL,
    "reason" VARCHAR(240) NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "return_stock_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_counts" (
    "id" UUID NOT NULL,
    "status" "InventoryCountStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by_id" UUID NOT NULL,
    "confirmed_by_id" UUID,
    "stock_operation_id" UUID,
    "counted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmed_at" TIMESTAMPTZ(3),

    CONSTRAINT "inventory_counts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_count_items" (
    "id" UUID NOT NULL,
    "inventory_count_id" UUID NOT NULL,
    "ingredient_id" UUID NOT NULL,
    "accounted_quantity" DECIMAL(16,6) NOT NULL,
    "actual_quantity" DECIMAL(16,6),
    "difference" DECIMAL(16,6),
    "unit_cost" DECIMAL(16,6),

    CONSTRAINT "inventory_count_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "categories_parent_id_sort_order_idx" ON "categories"("parent_id", "sort_order");

-- CreateIndex
CREATE INDEX "categories_active_sort_order_idx" ON "categories"("active", "sort_order");

-- CreateIndex
CREATE INDEX "products_category_id_active_idx" ON "products"("category_id", "active");

-- CreateIndex
CREATE INDEX "products_active_name_uz_idx" ON "products"("active", "name_uz");

-- CreateIndex
CREATE INDEX "ingredients_active_name_uz_idx" ON "ingredients"("active", "name_uz");

-- CreateIndex
CREATE INDEX "ingredients_quantity_on_hand_minimum_stock_idx" ON "ingredients"("quantity_on_hand", "minimum_stock");

-- CreateIndex
CREATE UNIQUE INDEX "recipes_product_id_key" ON "recipes"("product_id");

-- CreateIndex
CREATE INDEX "recipe_items_ingredient_id_idx" ON "recipe_items"("ingredient_id");

-- CreateIndex
CREATE UNIQUE INDEX "recipe_items_recipe_id_ingredient_id_key" ON "recipe_items"("recipe_id", "ingredient_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_operations_idempotency_key_key" ON "stock_operations"("idempotency_key");

-- CreateIndex
CREATE INDEX "stock_operations_type_occurred_at_idx" ON "stock_operations"("type", "occurred_at");

-- CreateIndex
CREATE INDEX "stock_operations_actor_id_occurred_at_idx" ON "stock_operations"("actor_id", "occurred_at");

-- CreateIndex
CREATE INDEX "stock_movements_ingredient_id_created_at_idx" ON "stock_movements"("ingredient_id", "created_at");

-- CreateIndex
CREATE INDEX "stock_movements_type_created_at_idx" ON "stock_movements"("type", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_operation_id_ingredient_id_key" ON "stock_movements"("operation_id", "ingredient_id");

-- CreateIndex
CREATE UNIQUE INDEX "purchases_operation_id_key" ON "purchases"("operation_id");

-- CreateIndex
CREATE INDEX "purchases_purchased_at_payment_method_idx" ON "purchases"("purchased_at", "payment_method");

-- CreateIndex
CREATE INDEX "purchase_items_ingredient_id_idx" ON "purchase_items"("ingredient_id");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_items_purchase_id_ingredient_id_key" ON "purchase_items"("purchase_id", "ingredient_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_write_offs_operation_id_key" ON "stock_write_offs"("operation_id");

-- CreateIndex
CREATE INDEX "stock_write_offs_ingredient_id_performed_at_idx" ON "stock_write_offs"("ingredient_id", "performed_at");

-- CreateIndex
CREATE UNIQUE INDEX "return_stock_receipts_operation_id_key" ON "return_stock_receipts"("operation_id");

-- CreateIndex
CREATE INDEX "return_stock_receipts_ingredient_id_received_at_idx" ON "return_stock_receipts"("ingredient_id", "received_at");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_counts_stock_operation_id_key" ON "inventory_counts"("stock_operation_id");

-- CreateIndex
CREATE INDEX "inventory_counts_status_counted_at_idx" ON "inventory_counts"("status", "counted_at");

-- CreateIndex
CREATE INDEX "inventory_count_items_ingredient_id_idx" ON "inventory_count_items"("ingredient_id");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_count_items_inventory_count_id_ingredient_id_key" ON "inventory_count_items"("inventory_count_id", "ingredient_id");

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_items" ADD CONSTRAINT "recipe_items_recipe_id_fkey" FOREIGN KEY ("recipe_id") REFERENCES "recipes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recipe_items" ADD CONSTRAINT "recipe_items_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_operations" ADD CONSTRAINT "stock_operations_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "stock_operations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "stock_operations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_items" ADD CONSTRAINT "purchase_items_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_items" ADD CONSTRAINT "purchase_items_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_write_offs" ADD CONSTRAINT "stock_write_offs_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "stock_operations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_write_offs" ADD CONSTRAINT "stock_write_offs_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_stock_receipts" ADD CONSTRAINT "return_stock_receipts_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "stock_operations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_stock_receipts" ADD CONSTRAINT "return_stock_receipts_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_counts" ADD CONSTRAINT "inventory_counts_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_counts" ADD CONSTRAINT "inventory_counts_confirmed_by_id_fkey" FOREIGN KEY ("confirmed_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_counts" ADD CONSTRAINT "inventory_counts_stock_operation_id_fkey" FOREIGN KEY ("stock_operation_id") REFERENCES "stock_operations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_count_items" ADD CONSTRAINT "inventory_count_items_inventory_count_id_fkey" FOREIGN KEY ("inventory_count_id") REFERENCES "inventory_counts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_count_items" ADD CONSTRAINT "inventory_count_items_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "ingredients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

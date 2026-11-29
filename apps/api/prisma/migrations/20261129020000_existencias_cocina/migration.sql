-- AlterTable
ALTER TABLE "ingredients" ADD COLUMN     "minStock" DOUBLE PRECISION,
ADD COLUMN     "stock" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "restaurants" ADD COLUMN     "kitchenStock" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ingredient_movements" (
    "id" UUID NOT NULL,
    "restaurantId" UUID NOT NULL,
    "ingredientId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "orderItemId" UUID,
    "note" TEXT,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ingredient_movements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ingredient_movements_ingredientId_createdAt_idx" ON "ingredient_movements"("ingredientId", "createdAt");

-- CreateIndex
CREATE INDEX "ingredient_movements_orderItemId_idx" ON "ingredient_movements"("orderItemId");

-- CreateIndex
CREATE INDEX "ingredient_movements_restaurantId_createdAt_idx" ON "ingredient_movements"("restaurantId", "createdAt");

-- AddForeignKey
ALTER TABLE "ingredient_movements" ADD CONSTRAINT "ingredient_movements_ingredientId_fkey" FOREIGN KEY ("ingredientId") REFERENCES "ingredients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


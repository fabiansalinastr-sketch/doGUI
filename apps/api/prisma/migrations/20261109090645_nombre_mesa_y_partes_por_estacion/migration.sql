-- AlterTable
ALTER TABLE "dishes" ADD COLUMN     "extraStationIds" UUID[] DEFAULT ARRAY[]::UUID[];

-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "parentItemId" UUID;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "guestName" TEXT;

-- CreateIndex
CREATE INDEX "order_items_parentItemId_idx" ON "order_items"("parentItemId");

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_parentItemId_fkey" FOREIGN KEY ("parentItemId") REFERENCES "order_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Las partes de un plato (filas en otras estaciones) no se cobran: el precio va en el principal.
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_part_no_price"
  CHECK ("parentItemId" IS NULL OR "unitPriceCents" = 0);

-- AlterTable
ALTER TABLE "sale_items" ALTER COLUMN "variantId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "sales" ADD COLUMN     "storeOrderId" UUID;

-- AlterTable
ALTER TABLE "store_orders" ADD COLUMN     "collectedAt" TIMESTAMPTZ(3);

-- CreateIndex
CREATE UNIQUE INDEX "sales_storeOrderId_key" ON "sales"("storeOrderId");

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_storeOrderId_fkey" FOREIGN KEY ("storeOrderId") REFERENCES "store_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;


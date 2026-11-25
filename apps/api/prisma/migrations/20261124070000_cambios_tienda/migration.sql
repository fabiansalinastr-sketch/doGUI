-- AlterTable
ALTER TABLE "sale_items" ADD COLUMN     "returnedQty" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "sales" ADD COLUMN     "exchangeOfId" UUID,
ADD COLUMN     "exchangeReturns" JSONB;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_exchangeOfId_fkey" FOREIGN KEY ("exchangeOfId") REFERENCES "sales"("id") ON DELETE SET NULL ON UPDATE CASCADE;


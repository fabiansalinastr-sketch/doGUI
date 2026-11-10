-- AlterTable
ALTER TABLE "bills" ADD COLUMN     "taxBreakdown" JSONB;

-- AlterTable
ALTER TABLE "dishes" ADD COLUMN     "ivaRateBp" INTEGER;

-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "ivaRateBp" INTEGER;

-- AlterTable
ALTER TABLE "restaurants" ADD COLUMN     "keepsAccounting" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "mainAddress" TEXT,
ADD COLUMN     "specialTaxpayer" TEXT,
ADD COLUMN     "taxRegime" TEXT NOT NULL DEFAULT 'GENERAL';

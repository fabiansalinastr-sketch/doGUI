-- AlterTable
ALTER TABLE "subscription_payments" ADD COLUMN     "commissionCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "commissionKind" TEXT,
ADD COLUMN     "sellerId" UUID;

-- CreateTable
CREATE TABLE "seller_payouts" (
    "id" UUID NOT NULL,
    "sellerId" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "reference" TEXT,
    "adminEmail" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seller_payouts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "seller_payouts_month_idx" ON "seller_payouts"("month");

-- CreateIndex
CREATE INDEX "subscription_payments_sellerId_createdAt_idx" ON "subscription_payments"("sellerId", "createdAt");

-- AddForeignKey
ALTER TABLE "seller_payouts" ADD CONSTRAINT "seller_payouts_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "sellers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "sellers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

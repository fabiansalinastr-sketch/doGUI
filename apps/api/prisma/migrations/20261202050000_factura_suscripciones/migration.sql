-- AlterTable
ALTER TABLE "electronic_docs" ADD COLUMN     "subscriptionPaymentId" UUID;

-- AlterTable
ALTER TABLE "subscription_payments" ADD COLUMN     "buyerEmail" TEXT,
ADD COLUMN     "buyerIdNumber" TEXT,
ADD COLUMN     "buyerIdType" TEXT,
ADD COLUMN     "buyerName" TEXT;

-- CreateTable
CREATE TABLE "platform_config" (
    "id" TEXT NOT NULL DEFAULT 'main',
    "issuerRestaurantId" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "platform_config_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "electronic_docs_subscriptionPaymentId_key" ON "electronic_docs"("subscriptionPaymentId");

-- AddForeignKey
ALTER TABLE "platform_config" ADD CONSTRAINT "platform_config_issuerRestaurantId_fkey" FOREIGN KEY ("issuerRestaurantId") REFERENCES "restaurants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "electronic_docs" ADD CONSTRAINT "electronic_docs_subscriptionPaymentId_fkey" FOREIGN KEY ("subscriptionPaymentId") REFERENCES "subscription_payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;


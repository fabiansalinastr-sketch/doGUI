-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'VENDEDOR';

-- AlterTable
ALTER TABLE "restaurants" ADD COLUMN     "ticketSeq" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "sales" ADD COLUMN     "sellerId" UUID;

-- CreateTable
CREATE TABLE "sale_tickets" (
    "id" UUID NOT NULL,
    "restaurantId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "sellerId" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ABIERTO',
    "items" JSONB NOT NULL,
    "customerName" TEXT,
    "saleId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sale_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sale_tickets_saleId_key" ON "sale_tickets"("saleId");

-- CreateIndex
CREATE INDEX "sale_tickets_restaurantId_status_idx" ON "sale_tickets"("restaurantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "sale_tickets_restaurantId_clientId_key" ON "sale_tickets"("restaurantId", "clientId");

-- CreateIndex
CREATE UNIQUE INDEX "sale_tickets_restaurantId_number_key" ON "sale_tickets"("restaurantId", "number");

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_tickets" ADD CONSTRAINT "sale_tickets_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_tickets" ADD CONSTRAINT "sale_tickets_sellerId_fkey" FOREIGN KEY ("sellerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_tickets" ADD CONSTRAINT "sale_tickets_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "sales"("id") ON DELETE SET NULL ON UPDATE CASCADE;


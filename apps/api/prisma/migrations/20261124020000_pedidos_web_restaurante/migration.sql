-- AlterTable
ALTER TABLE "categories" ADD COLUMN     "systemKind" TEXT;

-- AlterTable
ALTER TABLE "dishes" ADD COLUMN     "systemKind" TEXT;

-- CreateTable
CREATE TABLE "web_orders" (
    "id" UUID NOT NULL,
    "restaurantId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "trackingToken" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NUEVO',
    "delivery" TEXT NOT NULL,
    "payment" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "address" TEXT,
    "reference" TEXT,
    "zoneName" TEXT,
    "notes" TEXT,
    "items" JSONB NOT NULL,
    "subtotalCents" INTEGER NOT NULL,
    "shippingCents" INTEGER NOT NULL DEFAULT 0,
    "totalCents" INTEGER NOT NULL,
    "orderId" UUID,
    "handledById" UUID,
    "driverId" UUID,
    "collectedAt" TIMESTAMPTZ(3),
    "departedAt" TIMESTAMPTZ(3),
    "deliveredAt" TIMESTAMPTZ(3),
    "cancelReason" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "web_orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "web_orders_trackingToken_key" ON "web_orders"("trackingToken");

-- CreateIndex
CREATE UNIQUE INDEX "web_orders_orderId_key" ON "web_orders"("orderId");

-- CreateIndex
CREATE INDEX "web_orders_restaurantId_status_createdAt_idx" ON "web_orders"("restaurantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "web_orders_driverId_status_idx" ON "web_orders"("driverId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "web_orders_restaurantId_clientId_key" ON "web_orders"("restaurantId", "clientId");

-- CreateIndex
CREATE UNIQUE INDEX "web_orders_restaurantId_number_key" ON "web_orders"("restaurantId", "number");

-- AddForeignKey
ALTER TABLE "web_orders" ADD CONSTRAINT "web_orders_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "web_orders" ADD CONSTRAINT "web_orders_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "web_orders" ADD CONSTRAINT "web_orders_handledById_fkey" FOREIGN KEY ("handledById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "web_orders" ADD CONSTRAINT "web_orders_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


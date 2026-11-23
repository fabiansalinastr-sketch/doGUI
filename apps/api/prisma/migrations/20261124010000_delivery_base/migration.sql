-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'REPARTIDOR';

-- AlterTable
ALTER TABLE "restaurants" ADD COLUMN     "deliveryFreeFromCents" INTEGER,
ADD COLUMN     "deliveryMinCents" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "store_orders" ADD COLUMN     "deliveredAt" TIMESTAMPTZ(3),
ADD COLUMN     "departedAt" TIMESTAMPTZ(3),
ADD COLUMN     "driverId" UUID,
ADD COLUMN     "reference" TEXT,
ADD COLUMN     "zoneName" TEXT;

-- CreateTable
CREATE TABLE "delivery_zones" (
    "id" UUID NOT NULL,
    "restaurantId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "feeCents" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "delivery_zones_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "delivery_zones_restaurantId_name_key" ON "delivery_zones"("restaurantId", "name");

-- CreateIndex
CREATE INDEX "store_orders_driverId_status_idx" ON "store_orders"("driverId", "status");

-- AddForeignKey
ALTER TABLE "store_orders" ADD CONSTRAINT "store_orders_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_zones" ADD CONSTRAINT "delivery_zones_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


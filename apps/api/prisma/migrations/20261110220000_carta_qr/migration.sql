-- AlterTable
ALTER TABLE "dining_tables" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'MESA',
ADD COLUMN     "qrToken" TEXT;

-- AlterTable
ALTER TABLE "restaurants" ADD COLUMN     "qrMode" TEXT NOT NULL DEFAULT 'PEDIR';

-- CreateTable
CREATE TABLE "table_requests" (
    "id" UUID NOT NULL,
    "restaurantId" UUID NOT NULL,
    "tableId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "deviceKey" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "items" JSONB,
    "guestName" TEXT,
    "rejectReason" TEXT,
    "orderId" UUID,
    "roundId" UUID,
    "resolvedById" UUID,
    "resolvedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "table_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "table_requests_restaurantId_status_createdAt_idx" ON "table_requests"("restaurantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "table_requests_tableId_deviceKey_idx" ON "table_requests"("tableId", "deviceKey");

-- CreateIndex
CREATE UNIQUE INDEX "table_requests_restaurantId_clientId_key" ON "table_requests"("restaurantId", "clientId");

-- CreateIndex
CREATE UNIQUE INDEX "dining_tables_qrToken_key" ON "dining_tables"("qrToken");

-- AddForeignKey
ALTER TABLE "table_requests" ADD CONSTRAINT "table_requests_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "table_requests" ADD CONSTRAINT "table_requests_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "dining_tables"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "table_requests" ADD CONSTRAINT "table_requests_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- AlterTable
ALTER TABLE "restaurants" ADD COLUMN     "tiendaApartar" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "tiendaApartarDias" INTEGER NOT NULL DEFAULT 3;

-- CreateTable
CREATE TABLE "layaway_requests" (
    "id" UUID NOT NULL,
    "restaurantId" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "trackingToken" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NUEVO',
    "customerName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "notes" TEXT,
    "items" JSONB NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "layawayId" UUID,
    "rejectReason" TEXT,
    "handledById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "layaway_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "layaway_requests_trackingToken_key" ON "layaway_requests"("trackingToken");
CREATE UNIQUE INDEX "layaway_requests_layawayId_key" ON "layaway_requests"("layawayId");
CREATE INDEX "layaway_requests_restaurantId_status_idx" ON "layaway_requests"("restaurantId", "status");
CREATE INDEX "layaway_requests_restaurantId_phone_idx" ON "layaway_requests"("restaurantId", "phone");
CREATE UNIQUE INDEX "layaway_requests_restaurantId_clientId_key" ON "layaway_requests"("restaurantId", "clientId");

-- AddForeignKey
ALTER TABLE "layaway_requests" ADD CONSTRAINT "layaway_requests_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "layaway_requests" ADD CONSTRAINT "layaway_requests_layawayId_fkey" FOREIGN KEY ("layawayId") REFERENCES "layaways"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "layaway_requests" ADD CONSTRAINT "layaway_requests_handledById_fkey" FOREIGN KEY ("handledById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

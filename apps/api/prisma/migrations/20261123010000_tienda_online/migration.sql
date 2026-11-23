-- AlterTable
ALTER TABLE "products" ADD COLUMN     "online" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "restaurants" ADD COLUMN     "storeOrderSeq" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "tiendaEnvio" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "tiendaEnvioCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "tiendaOnline" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "tiendaPagoInfo" TEXT,
ADD COLUMN     "tiendaRetiro" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "tiendaWhatsapp" TEXT;

-- CreateTable
CREATE TABLE "store_orders" (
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
    "email" TEXT,
    "address" TEXT,
    "notes" TEXT,
    "subtotalCents" INTEGER NOT NULL,
    "shippingCents" INTEGER NOT NULL DEFAULT 0,
    "totalCents" INTEGER NOT NULL,
    "paidAt" TIMESTAMPTZ(3),
    "cancelReason" TEXT,
    "stockTaken" BOOLEAN NOT NULL DEFAULT false,
    "handledById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "store_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "store_order_items" (
    "id" UUID NOT NULL,
    "restaurantId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "variantId" UUID NOT NULL,
    "productName" TEXT NOT NULL,
    "variantLabel" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPriceCents" INTEGER NOT NULL,

    CONSTRAINT "store_order_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "store_orders_trackingToken_key" ON "store_orders"("trackingToken");

-- CreateIndex
CREATE INDEX "store_orders_restaurantId_status_createdAt_idx" ON "store_orders"("restaurantId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "store_orders_restaurantId_clientId_key" ON "store_orders"("restaurantId", "clientId");

-- CreateIndex
CREATE UNIQUE INDEX "store_orders_restaurantId_number_key" ON "store_orders"("restaurantId", "number");

-- CreateIndex
CREATE INDEX "store_order_items_orderId_idx" ON "store_order_items"("orderId");

-- AddForeignKey
ALTER TABLE "store_orders" ADD CONSTRAINT "store_orders_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_orders" ADD CONSTRAINT "store_orders_handledById_fkey" FOREIGN KEY ("handledById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_order_items" ADD CONSTRAINT "store_order_items_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_order_items" ADD CONSTRAINT "store_order_items_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "store_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "store_order_items" ADD CONSTRAINT "store_order_items_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


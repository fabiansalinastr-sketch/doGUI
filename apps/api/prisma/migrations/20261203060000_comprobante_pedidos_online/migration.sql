-- Comprobante de transferencia que sube el cliente en sus pedidos online.
ALTER TABLE "store_orders" ADD COLUMN "proofMediaId" UUID,
ADD COLUMN "proofAt" TIMESTAMPTZ(3);

ALTER TABLE "web_orders" ADD COLUMN "proofMediaId" UUID,
ADD COLUMN "proofAt" TIMESTAMPTZ(3);

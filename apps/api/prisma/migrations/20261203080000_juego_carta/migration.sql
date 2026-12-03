-- Juego de memoria «Juega mientras esperas» en la carta QR y el seguimiento de pedidos online.
ALTER TABLE "restaurants" ADD COLUMN "cartaGame" BOOLEAN NOT NULL DEFAULT true;

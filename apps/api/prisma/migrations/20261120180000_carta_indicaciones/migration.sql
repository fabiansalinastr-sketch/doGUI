-- Carta QR: el dueño decide si el cliente puede escribir indicaciones libres (apagado por defecto).
ALTER TABLE "restaurants" ADD COLUMN "cartaNotes" BOOLEAN NOT NULL DEFAULT false;

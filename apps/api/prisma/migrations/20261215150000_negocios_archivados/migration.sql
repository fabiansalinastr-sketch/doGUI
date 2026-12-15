-- Negocios archivados desde la plataforma (ya no funcionan): ocultos y sin acceso.
ALTER TABLE "restaurants" ADD COLUMN "archivedAt" TIMESTAMPTZ(3);

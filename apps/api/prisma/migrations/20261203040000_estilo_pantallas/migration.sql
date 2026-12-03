-- Estilo de las pantallas del personal y uso del color de la marca.
ALTER TABLE "restaurants" ADD COLUMN "appTheme" TEXT NOT NULL DEFAULT 'GRAFITO',
ADD COLUMN "appBrand" BOOLEAN NOT NULL DEFAULT false;

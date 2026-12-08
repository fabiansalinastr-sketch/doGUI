-- Más fotos por producto para la ficha de la tienda online (la principal sigue en "photoUrl").
ALTER TABLE "products" ADD COLUMN "extraPhotos" TEXT[] DEFAULT ARRAY[]::TEXT[];

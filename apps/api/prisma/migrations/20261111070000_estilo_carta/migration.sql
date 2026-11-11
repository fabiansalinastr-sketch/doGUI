-- AlterTable
ALTER TABLE "restaurants" ADD COLUMN     "cartaColor" TEXT,
ADD COLUMN     "cartaStyle" TEXT NOT NULL DEFAULT 'NOCHE',
ADD COLUMN     "logoUrl" TEXT;


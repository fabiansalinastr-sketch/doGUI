-- AlterTable
ALTER TABLE "restaurants" ADD COLUMN     "onlineEtaMax" INTEGER,
ADD COLUMN     "onlineEtaMin" INTEGER,
ADD COLUMN     "onlineHours" JSONB,
ADD COLUMN     "onlinePausedUntil" TIMESTAMPTZ(3);


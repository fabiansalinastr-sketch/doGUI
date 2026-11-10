-- AlterTable
ALTER TABLE "dishes" ADD COLUMN     "quickNotes" TEXT[] DEFAULT ARRAY[]::TEXT[];

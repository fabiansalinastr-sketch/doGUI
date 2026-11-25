-- AlterTable
ALTER TABLE "electronic_docs" ADD COLUMN     "emailError" TEXT,
ADD COLUMN     "emailTo" TEXT,
ADD COLUMN     "emailedAt" TIMESTAMPTZ(3);


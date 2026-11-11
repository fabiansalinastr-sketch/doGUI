-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "aNombreDe" TEXT;

-- AlterTable
ALTER TABLE "media_files" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'FOTO';

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "payerName" TEXT,
ADD COLUMN     "proofMediaId" UUID;


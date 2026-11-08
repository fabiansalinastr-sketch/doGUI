-- AlterTable
ALTER TABLE "devices" ADD COLUMN     "pinFailedAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "pinLockedUntil" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "users" DROP COLUMN "pinFailedAttempts",
DROP COLUMN "pinLockedUntil";


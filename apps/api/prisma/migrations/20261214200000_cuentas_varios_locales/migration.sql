-- Cuentas de dueño con varios locales: el correo y la contraseña pasan de users a accounts.
-- Cada usuario que hoy inicia sesión con correo recibe su propia cuenta (no se unen cuentas).

-- CreateTable
CREATE TABLE "accounts" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT,
    "name" TEXT NOT NULL,
    "lastRestaurantId" UUID,
    "lastLoginAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "accounts_email_key" ON "accounts"("email");

-- AlterTable
ALTER TABLE "users" ADD COLUMN "accountId" UUID;

-- AlterTable
ALTER TABLE "refresh_tokens" ADD COLUMN "accountId" UUID;

-- Datos: una cuenta por cada usuario con correo.
INSERT INTO "accounts" ("id", "email", "passwordHash", "name", "lastRestaurantId", "lastLoginAt", "createdAt", "updatedAt")
SELECT gen_random_uuid(), u."email", u."passwordHash", u."name", u."restaurantId", u."lastLoginAt", u."createdAt", CURRENT_TIMESTAMP
FROM "users" u
WHERE u."email" IS NOT NULL;

UPDATE "users" u SET "accountId" = a."id"
FROM "accounts" a
WHERE u."email" = a."email";

-- DropIndex
DROP INDEX "users_email_key";

-- AlterTable
ALTER TABLE "users" DROP COLUMN "email",
DROP COLUMN "passwordHash";

-- CreateIndex
CREATE UNIQUE INDEX "users_accountId_restaurantId_key" ON "users"("accountId", "restaurantId");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

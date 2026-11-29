-- AlterTable
ALTER TABLE "ingredient_movements" ADD COLUMN     "countId" UUID,
ADD COLUMN     "valueCents" DOUBLE PRECISION;

-- CreateTable
CREATE TABLE "kitchen_counts" (
    "id" UUID NOT NULL,
    "restaurantId" UUID NOT NULL,
    "note" TEXT,
    "lines" JSONB NOT NULL,
    "totalDiffCents" DOUBLE PRECISION NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kitchen_counts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "kitchen_counts_restaurantId_createdAt_idx" ON "kitchen_counts"("restaurantId", "createdAt");

-- AddForeignKey
ALTER TABLE "kitchen_counts" ADD CONSTRAINT "kitchen_counts_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


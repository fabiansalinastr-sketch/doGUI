-- AlterTable
ALTER TABLE "dishes" ADD COLUMN     "optionGroups" JSONB;

-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "options" JSONB,
ADD COLUMN     "optionsLabel" TEXT;


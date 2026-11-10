-- AlterTable
ALTER TABLE "restaurants" ADD COLUMN     "creditNoteSeq" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "credit_notes" (
    "id" UUID NOT NULL,
    "restaurantId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "cashSessionId" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "sequential" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "refundMethod" "PayMethod" NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_notes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "credit_notes_invoiceId_key" ON "credit_notes"("invoiceId");

-- CreateIndex
CREATE INDEX "credit_notes_restaurantId_createdAt_idx" ON "credit_notes"("restaurantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "credit_notes_restaurantId_number_key" ON "credit_notes"("restaurantId", "number");

-- AddForeignKey
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_cashSessionId_fkey" FOREIGN KEY ("cashSessionId") REFERENCES "cash_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

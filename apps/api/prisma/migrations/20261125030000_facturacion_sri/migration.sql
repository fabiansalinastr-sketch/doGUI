-- CreateTable
CREATE TABLE "sri_settings" (
    "restaurantId" UUID NOT NULL,
    "environment" TEXT NOT NULL DEFAULT 'APAGADO',
    "certP12" BYTEA,
    "certPassword" TEXT,
    "certSubject" TEXT,
    "certIssuer" TEXT,
    "certSerial" TEXT,
    "certValidFrom" TIMESTAMPTZ(3),
    "certExpiresAt" TIMESTAMPTZ(3),
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sri_settings_pkey" PRIMARY KEY ("restaurantId")
);

-- CreateTable
CREATE TABLE "electronic_docs" (
    "id" UUID NOT NULL,
    "restaurantId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "invoiceId" UUID,
    "creditNoteId" UUID,
    "saleId" UUID,
    "voidSaleId" UUID,
    "number" TEXT NOT NULL,
    "sequential" INTEGER NOT NULL,
    "accessKey" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "messages" JSONB,
    "signedXml" TEXT,
    "authorizationNumber" TEXT,
    "authorizedAt" TIMESTAMPTZ(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "issuedAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "electronic_docs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "electronic_docs_invoiceId_key" ON "electronic_docs"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "electronic_docs_creditNoteId_key" ON "electronic_docs"("creditNoteId");

-- CreateIndex
CREATE UNIQUE INDEX "electronic_docs_saleId_key" ON "electronic_docs"("saleId");

-- CreateIndex
CREATE UNIQUE INDEX "electronic_docs_voidSaleId_key" ON "electronic_docs"("voidSaleId");

-- CreateIndex
CREATE UNIQUE INDEX "electronic_docs_accessKey_key" ON "electronic_docs"("accessKey");

-- CreateIndex
CREATE INDEX "electronic_docs_status_nextAttemptAt_idx" ON "electronic_docs"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "electronic_docs_restaurantId_createdAt_idx" ON "electronic_docs"("restaurantId", "createdAt");

-- AddForeignKey
ALTER TABLE "sri_settings" ADD CONSTRAINT "sri_settings_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "electronic_docs" ADD CONSTRAINT "electronic_docs_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "electronic_docs" ADD CONSTRAINT "electronic_docs_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "electronic_docs" ADD CONSTRAINT "electronic_docs_creditNoteId_fkey" FOREIGN KEY ("creditNoteId") REFERENCES "credit_notes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "electronic_docs" ADD CONSTRAINT "electronic_docs_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "sales"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "electronic_docs" ADD CONSTRAINT "electronic_docs_voidSaleId_fkey" FOREIGN KEY ("voidSaleId") REFERENCES "sales"("id") ON DELETE SET NULL ON UPDATE CASCADE;


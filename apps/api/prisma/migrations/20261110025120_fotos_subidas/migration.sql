-- CreateTable
CREATE TABLE "media_files" (
    "id" UUID NOT NULL,
    "restaurantId" UUID NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "bytes" BYTEA NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_files_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "media_files_restaurantId_idx" ON "media_files"("restaurantId");

-- AddForeignKey
ALTER TABLE "media_files" ADD CONSTRAINT "media_files_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "restaurants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

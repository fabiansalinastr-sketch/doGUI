-- CreateIndex
CREATE INDEX "orders_restaurantId_closedAt_idx" ON "orders"("restaurantId", "closedAt");


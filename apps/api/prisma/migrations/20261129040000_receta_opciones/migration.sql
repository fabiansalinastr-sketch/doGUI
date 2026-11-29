-- CreateTable
CREATE TABLE "option_recipe_items" (
    "id" UUID NOT NULL,
    "restaurantId" UUID NOT NULL,
    "dishId" UUID NOT NULL,
    "optionId" TEXT NOT NULL,
    "ingredientId" UUID NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "option_recipe_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "option_recipe_items_restaurantId_idx" ON "option_recipe_items"("restaurantId");

-- CreateIndex
CREATE UNIQUE INDEX "option_recipe_items_dishId_optionId_ingredientId_key" ON "option_recipe_items"("dishId", "optionId", "ingredientId");

-- AddForeignKey
ALTER TABLE "option_recipe_items" ADD CONSTRAINT "option_recipe_items_dishId_fkey" FOREIGN KEY ("dishId") REFERENCES "dishes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "option_recipe_items" ADD CONSTRAINT "option_recipe_items_ingredientId_fkey" FOREIGN KEY ("ingredientId") REFERENCES "ingredients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


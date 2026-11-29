import { type Prisma } from '@prisma/client';
import { type TenantClient } from '../tenancy/tenant-prisma.service';

/**
 * Descuento de ingredientes por receta (inventario de cocina, fase 2). Corre dentro de la misma
 * transacción que crea o cancela los platos: si falla, no se guarda el pedido a medias.
 */

/** La transacción del negocio (con el filtro por restaurante). */
type Tx = Parameters<Parameters<TenantClient['$transaction']>[0]>[0];

export interface ItemConsumo {
  id: string;
  dishId: string;
  quantity: number;
  /** Ids de las opciones elegidas (extras, guarniciones). */
  optionIds?: string[];
}

/**
 * Al enviar platos a cocina: resta lo que lleva cada porción más lo de cada opción elegida (si el
 * negocio lo activó). Un movimiento por ingrediente y plato del pedido.
 */
export async function descontarIngredientes(
  tx: Tx,
  restaurantId: string,
  items: ItemConsumo[],
  actorId: string | null,
): Promise<void> {
  if (items.length === 0) return;
  const r = await tx.restaurant.findUnique({
    where: { id: restaurantId },
    select: { kitchenStock: true },
  });
  if (!r?.kitchenStock) return;
  const dishIds = [...new Set(items.map((i) => i.dishId))];
  const [recipe, optionRecipe] = await Promise.all([
    tx.recipeItem.findMany({
      where: { dishId: { in: dishIds } },
      select: { dishId: true, ingredientId: true, quantity: true },
    }),
    tx.optionRecipeItem.findMany({
      where: { dishId: { in: dishIds } },
      select: { dishId: true, optionId: true, ingredientId: true, quantity: true },
    }),
  ]);
  if (recipe.length === 0 && optionRecipe.length === 0) return;
  type Line = { ingredientId: string; quantity: number };
  const byDish = new Map<string, Line[]>();
  for (const x of recipe) byDish.set(x.dishId, [...(byDish.get(x.dishId) ?? []), x]);
  const byOption = new Map<string, Line[]>();
  for (const x of optionRecipe) {
    const k = `${x.dishId}:${x.optionId}`;
    byOption.set(k, [...(byOption.get(k) ?? []), x]);
  }

  const totals = new Map<string, number>();
  const movements: Prisma.IngredientMovementCreateManyInput[] = [];
  for (const item of items) {
    const perItem = new Map<string, number>();
    const lines = [
      ...(byDish.get(item.dishId) ?? []),
      ...(item.optionIds ?? []).flatMap((o) => byOption.get(`${item.dishId}:${o}`) ?? []),
    ];
    for (const x of lines) {
      perItem.set(x.ingredientId, (perItem.get(x.ingredientId) ?? 0) + x.quantity * item.quantity);
    }
    for (const [ingredientId, q] of perItem) {
      totals.set(ingredientId, (totals.get(ingredientId) ?? 0) + q);
      movements.push({
        restaurantId,
        ingredientId,
        type: 'VENTA',
        quantity: -q,
        orderItemId: item.id,
        createdById: actorId,
      });
    }
  }
  for (const [ingredientId, q] of totals) {
    await tx.ingredient.update({ where: { id: ingredientId }, data: { stock: { decrement: q } } });
  }
  if (movements.length) await tx.ingredientMovement.createMany({ data: movements });
}

/**
 * Al cancelar un plato que no se empezó a preparar: devuelve lo descontado por él (solo lo que
 * realmente se descontó, aunque la receta haya cambiado después).
 */
export async function devolverIngredientes(
  tx: Tx,
  restaurantId: string,
  orderItemId: string,
  actorId: string | null,
): Promise<void> {
  const moves = await tx.ingredientMovement.findMany({
    where: { orderItemId },
    select: { ingredientId: true, quantity: true },
  });
  const net = new Map<string, number>();
  for (const m of moves) net.set(m.ingredientId, (net.get(m.ingredientId) ?? 0) + m.quantity);
  const back: Prisma.IngredientMovementCreateManyInput[] = [];
  for (const [ingredientId, q] of net) {
    if (q >= 0) continue; // ya devuelto
    await tx.ingredient.update({ where: { id: ingredientId }, data: { stock: { increment: -q } } });
    back.push({
      restaurantId,
      ingredientId,
      type: 'DEVOLUCION',
      quantity: -q,
      orderItemId,
      note: 'Plato cancelado antes de prepararse',
      createdById: actorId,
    });
  }
  if (back.length) await tx.ingredientMovement.createMany({ data: back });
}

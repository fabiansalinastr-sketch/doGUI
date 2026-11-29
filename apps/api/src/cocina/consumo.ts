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
}

/** Al enviar platos a cocina: resta lo que lleva cada porción (si el negocio lo activó). */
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
  const recipe = await tx.recipeItem.findMany({
    where: { dishId: { in: [...new Set(items.map((i) => i.dishId))] } },
    select: { dishId: true, ingredientId: true, quantity: true },
  });
  if (recipe.length === 0) return;
  const byDish = new Map<string, typeof recipe>();
  for (const x of recipe) byDish.set(x.dishId, [...(byDish.get(x.dishId) ?? []), x]);

  const totals = new Map<string, number>();
  const movements: Prisma.IngredientMovementCreateManyInput[] = [];
  for (const item of items) {
    for (const x of byDish.get(item.dishId) ?? []) {
      const q = x.quantity * item.quantity;
      totals.set(x.ingredientId, (totals.get(x.ingredientId) ?? 0) + q);
      movements.push({
        restaurantId,
        ingredientId: x.ingredientId,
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
  await tx.ingredientMovement.createMany({ data: movements });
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

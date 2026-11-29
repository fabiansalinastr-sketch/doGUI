import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type AuthUser,
  type DishCostDto,
  type IngredientDto,
  type IngredientPurchaseDto,
  type IngredientPurchasesDto,
  type IngredientUnit,
  UNIT_INFO,
  costOf,
  netPriceCents,
} from '@dogui/shared';
import { requireRestaurantId } from '../tenancy/tenant-context';
import { TenantPrismaService } from '../tenancy/tenant-prisma.service';

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Inventario de cocina, fase 1: ingredientes, recetas, costo por plato y compras. */
@Injectable()
export class CocinaService {
  constructor(private readonly tp: TenantPrismaService) {}

  // ─────────────────────────── Ingredientes ───────────────────────────

  async ingredients(): Promise<IngredientDto[]> {
    const rows = await this.tp.db.ingredient.findMany({
      where: { archivedAt: null },
      orderBy: { name: 'asc' },
      include: {
        _count: { select: { recipeItems: true } },
        purchases: { orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } },
      },
    });
    return rows.map((i) => ({
      id: i.id,
      name: i.name,
      unit: i.unit as IngredientUnit,
      unitCost: i.unitCost,
      usedIn: i._count.recipeItems,
      lastPurchaseAt: i.purchases[0]?.createdAt.toISOString() ?? null,
    }));
  }

  private async assertFreeName(name: string, exceptId?: string): Promise<void> {
    const dup = await this.tp.db.ingredient.findFirst({
      where: {
        name: { equals: name, mode: 'insensitive' },
        archivedAt: null,
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (dup) throw new ConflictException(`Ya existe el ingrediente «${name}».`);
  }

  async createIngredient(dto: {
    name: string;
    unit: IngredientUnit;
    costPerBigUnitCents?: number;
  }): Promise<IngredientDto> {
    const name = dto.name.trim();
    await this.assertFreeName(name);
    const i = await this.tp.db.ingredient.create({
      data: {
        restaurantId: requireRestaurantId(),
        name,
        unit: dto.unit,
        unitCost: (dto.costPerBigUnitCents ?? 0) / UNIT_INFO[dto.unit].factor,
      },
    });
    return (await this.ingredients()).find((x) => x.id === i.id)!;
  }

  async updateIngredient(
    id: string,
    dto: { name?: string; costPerBigUnitCents?: number },
  ): Promise<IngredientDto> {
    const i = await this.tp.db.ingredient.findFirst({ where: { id, archivedAt: null } });
    if (!i) throw new NotFoundException('No se encontró el ingrediente.');
    const name = dto.name?.trim();
    if (name) await this.assertFreeName(name, id);
    await this.tp.db.ingredient.update({
      where: { id },
      data: {
        ...(name ? { name } : {}),
        ...(dto.costPerBigUnitCents !== undefined
          ? { unitCost: dto.costPerBigUnitCents / UNIT_INFO[i.unit as IngredientUnit].factor }
          : {}),
      },
    });
    return (await this.ingredients()).find((x) => x.id === id)!;
  }

  /** Se quita si no está en ninguna receta; si tiene compras, se archiva (queda el historial). */
  async removeIngredient(id: string): Promise<{ result: 'BORRADO' | 'ARCHIVADO' }> {
    const i = await this.tp.db.ingredient.findFirst({
      where: { id, archivedAt: null },
      include: {
        recipeItems: { include: { dish: { select: { name: true } } }, take: 3 },
        _count: { select: { purchases: true, recipeItems: true } },
      },
    });
    if (!i) throw new NotFoundException('No se encontró el ingrediente.');
    if (i._count.recipeItems > 0) {
      const names = i.recipeItems.map((r) => r.dish.name).join(', ');
      throw new ConflictException(
        `Está en la receta de ${names}${i._count.recipeItems > 3 ? ' y otros' : ''}: quítalo de ahí primero.`,
      );
    }
    if (i._count.purchases > 0) {
      await this.tp.db.ingredient.update({ where: { id }, data: { archivedAt: new Date() } });
      return { result: 'ARCHIVADO' };
    }
    await this.tp.db.ingredient.delete({ where: { id } });
    return { result: 'BORRADO' };
  }

  // ─────────────────────────── Recetas y costos ───────────────────────────

  async dishCosts(): Promise<DishCostDto[]> {
    const r = await this.tp.db.restaurant.findUniqueOrThrow({
      where: { id: requireRestaurantId() },
      select: { ivaRateBp: true, pricesIncludeIva: true },
    });
    const since = new Date(Date.now() - 30 * 24 * 3600_000);
    const [dishes, sold] = await Promise.all([
      this.tp.db.dish.findMany({
        where: { archivedAt: null, deletedAt: null, systemKind: null },
        orderBy: [{ category: { sortOrder: 'asc' } }, { sortOrder: 'asc' }, { name: 'asc' }],
        include: {
          category: { select: { name: true } },
          recipe: { include: { ingredient: true } },
        },
      }),
      this.tp.db.orderItem.groupBy({
        by: ['dishId'],
        where: { createdAt: { gte: since }, status: { not: 'CANCELADO' }, parentItemId: null },
        _sum: { quantity: true },
      }),
    ]);
    const soldBy = new Map(sold.map((s) => [s.dishId, s._sum.quantity ?? 0]));
    return dishes.map((d) => {
      const recipe = d.recipe
        .map((x) => ({
          ingredientId: x.ingredientId,
          name: x.ingredient.name,
          unit: x.ingredient.unit as IngredientUnit,
          quantity: x.quantity,
          costCents: round2(costOf(x.quantity, x.ingredient.unitCost)),
        }))
        .sort((a, b) => b.costCents - a.costCents);
      const net = round2(
        netPriceCents(d.priceCents, d.ivaRateBp ?? r.ivaRateBp, r.pricesIncludeIva),
      );
      const cost = recipe.length ? round2(recipe.reduce((a, x) => a + x.costCents, 0)) : null;
      return {
        dishId: d.id,
        name: d.name,
        categoryName: d.category.name,
        priceCents: d.priceCents,
        netPriceCents: net,
        costCents: cost,
        marginCents: cost === null ? null : round2(net - cost),
        foodCostPct: cost === null || net <= 0 ? null : Math.round((cost / net) * 1000) / 10,
        soldLast30: soldBy.get(d.id) ?? 0,
        recipe,
      };
    });
  }

  async setRecipe(
    dishId: string,
    items: { ingredientId: string; quantity: number }[],
  ): Promise<DishCostDto> {
    const dish = await this.tp.db.dish.findFirst({
      where: { id: dishId, deletedAt: null, systemKind: null },
      select: { id: true },
    });
    if (!dish) throw new NotFoundException('No se encontró el plato.');
    const ids = items.map((i) => i.ingredientId);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('Un ingrediente aparece dos veces en la receta.');
    }
    if (items.some((i) => !(i.quantity > 0) || i.quantity > 1_000_000)) {
      throw new BadRequestException('Revisa las cantidades de la receta.');
    }
    const found = await this.tp.db.ingredient.count({
      where: { id: { in: ids }, archivedAt: null },
    });
    if (found !== ids.length) throw new BadRequestException('Hay un ingrediente que ya no existe.');
    const restaurantId = requireRestaurantId();
    await this.tp.db.$transaction(async (tx) => {
      await tx.recipeItem.deleteMany({ where: { dishId } });
      if (items.length) {
        await tx.recipeItem.createMany({
          data: items.map((i) => ({
            restaurantId,
            dishId,
            ingredientId: i.ingredientId,
            quantity: i.quantity,
          })),
        });
      }
    });
    return (await this.dishCosts()).find((d) => d.dishId === dishId)!;
  }

  // ─────────────────────────── Compras ───────────────────────────

  async purchases(limit = 50): Promise<IngredientPurchasesDto> {
    const r = await this.tp.db.restaurant.findUniqueOrThrow({
      where: { id: requireRestaurantId() },
      select: { timezone: true },
    });
    // Inicio del mes en la zona del negocio.
    const ym = new Intl.DateTimeFormat('en-CA', {
      timeZone: r.timezone,
      year: 'numeric',
      month: '2-digit',
    }).format(new Date());
    const monthStart = new Date(`${ym}-01T05:00:00Z`);
    const [rows, month] = await Promise.all([
      this.tp.db.ingredientPurchase.findMany({
        orderBy: { createdAt: 'desc' },
        take: Math.min(Math.max(limit, 1), 200),
        include: {
          ingredient: { select: { name: true, unit: true } },
          createdBy: { select: { name: true } },
        },
      }),
      this.tp.db.ingredientPurchase.aggregate({
        where: { createdAt: { gte: monthStart } },
        _sum: { totalCents: true },
      }),
    ]);
    return {
      purchases: rows.map((p): IngredientPurchaseDto => ({
        id: p.id,
        ingredientId: p.ingredientId,
        ingredientName: p.ingredient.name,
        unit: p.ingredient.unit as IngredientUnit,
        quantity: p.quantity,
        totalCents: p.totalCents,
        supplier: p.supplier,
        createdAt: p.createdAt.toISOString(),
        createdByName: p.createdBy.name,
      })),
      monthTotalCents: month._sum.totalCents ?? 0,
    };
  }

  /** Registra una compra: el costo del ingrediente pasa a ser el de esta compra. */
  async addPurchase(
    dto: { ingredientId: string; quantity: number; totalCents: number; supplier?: string },
    actor: AuthUser,
  ): Promise<IngredientPurchasesDto> {
    const i = await this.tp.db.ingredient.findFirst({
      where: { id: dto.ingredientId, archivedAt: null },
    });
    if (!i) throw new NotFoundException('No se encontró el ingrediente.');
    await this.tp.db.$transaction(async (tx) => {
      await tx.ingredientPurchase.create({
        data: {
          restaurantId: requireRestaurantId(),
          ingredientId: i.id,
          quantity: dto.quantity,
          totalCents: dto.totalCents,
          supplier: dto.supplier?.trim() || null,
          createdById: actor.id,
        },
      });
      await tx.ingredient.update({
        where: { id: i.id },
        data: { unitCost: dto.totalCents / dto.quantity },
      });
    });
    return this.purchases();
  }
}

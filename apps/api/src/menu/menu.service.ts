import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type CategoryDto,
  type DishDto,
  DomainEventType,
  type MenuChangedPayload,
  type MenuResponse,
  SocketEvents,
  type StationDto,
  type PopularDishesResponse,
  type DeleteResult,
  type DishOptionGroup,
} from '@dogui/shared';
import { type Dish, Prisma } from '@prisma/client';
import { withUniqueName } from '../common/prisma-errors';
import { DomainEventsService } from '../events/domain-events.service';
import { RealtimeService } from '../realtime/realtime.service';
import { requireRestaurantId } from '../tenancy/tenant-context';
import { TenantPrismaService } from '../tenancy/tenant-prisma.service';
import {
  type CreateCategoryDto,
  type CreateDishDto,
  type CreateStationDto,
  type UpdateCategoryDto,
  type UpdateDishDto,
  type UpdateStationDto,
} from './menu.dto';

/** Grupos de opciones para guardar: vacío = sin opciones (null); undefined = no se cambian. */
function optionGroupsJson(
  groups: DishOptionGroup[] | undefined,
): Prisma.InputJsonValue | typeof Prisma.DbNull | undefined {
  if (groups === undefined) return undefined;
  return groups.length
    ? (JSON.parse(JSON.stringify(groups)) as Prisma.InputJsonValue)
    : Prisma.DbNull;
}

export function toDishDto(d: Dish): DishDto {
  return {
    id: d.id,
    categoryId: d.categoryId,
    stationId: d.stationId,
    extraStationIds: d.extraStationIds,
    name: d.name,
    description: d.description,
    ingredients: d.ingredients,
    quickNotes: d.quickNotes,
    optionGroups: (d.optionGroups as unknown as DishOptionGroup[] | null) ?? [],
    priceCents: d.priceCents,
    ivaRateBp: d.ivaRateBp,
    photoUrl: d.photoUrl,
    available: d.available,
    sortOrder: d.sortOrder,
    archivedAt: d.archivedAt?.toISOString() ?? null,
    deletedAt: d.deletedAt?.toISOString() ?? null,
  };
}

/** Platos visibles: sin archivar y sin los internos de la app (ej.: la línea del envío). */
const notArchived = { archivedAt: null, systemKind: null };

@Injectable()
export class MenuService {
  constructor(
    private readonly tp: TenantPrismaService,
    private readonly realtime: RealtimeService,
    private readonly events: DomainEventsService,
  ) {}

  private changed(payload: MenuChangedPayload = {}): void {
    this.realtime.toRestaurant(SocketEvents.MENU_CHANGED, payload);
  }

  // ─────────── Menú para meseros y cocina ───────────

  async menu(): Promise<MenuResponse> {
    const [categories, stations] = await Promise.all([
      this.tp.db.category.findMany({
        where: { active: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        include: {
          dishes: { where: notArchived, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] },
        },
      }),
      this.stations(),
    ]);
    return {
      categories: categories.map((c) => ({
        id: c.id,
        name: c.name,
        sortOrder: c.sortOrder,
        dishes: c.dishes.map(toDishDto),
      })),
      stations: stations.filter((s) => s.active),
    };
  }

  // ─────────── Estaciones ───────────

  async stations(): Promise<StationDto[]> {
    const rows = await this.tp.db.station.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { dishes: { where: notArchived } } } },
    });
    return rows.map((s) => ({
      id: s.id,
      name: s.name,
      sortOrder: s.sortOrder,
      active: s.active,
      dishCount: s._count.dishes,
    }));
  }

  async createStation(dto: CreateStationDto): Promise<StationDto> {
    const sortOrder = (await this.tp.db.station.count()) + 1;
    const s = await withUniqueName(
      () =>
        this.tp.db.station.create({
          data: { restaurantId: requireRestaurantId(), name: dto.name, sortOrder },
        }),
      'Ya existe una estación con ese nombre.',
    );
    this.changed();
    return { id: s.id, name: s.name, sortOrder: s.sortOrder, active: s.active, dishCount: 0 };
  }

  async updateStation(id: string, dto: UpdateStationDto): Promise<StationDto> {
    await this.findStation(id);
    if (dto.active === false) {
      const dishes = await this.tp.db.dish.count({
        where: { OR: [{ stationId: id }, { extraStationIds: { has: id } }], ...notArchived },
      });
      if (dishes > 0) {
        throw new ConflictException(
          dishes === 1
            ? 'La estación tiene 1 plato. Pásalo a otra estación antes de desactivarla.'
            : `La estación tiene ${dishes} platos. Pásalos a otra estación antes de desactivarla.`,
        );
      }
    }
    await withUniqueName(
      () => this.tp.db.station.update({ where: { id }, data: dto }),
      'Ya existe una estación con ese nombre.',
    );
    this.changed();
    return (await this.stations()).find((s) => s.id === id)!;
  }

  async reorderStations(ids: string[]): Promise<StationDto[]> {
    await this.assertAll('station', ids);
    await this.tp.db.$transaction(
      ids.map((id, i) => this.tp.db.station.update({ where: { id }, data: { sortOrder: i + 1 } })),
    );
    this.changed();
    return this.stations();
  }

  // ─────────── Categorías ───────────

  async categories(): Promise<CategoryDto[]> {
    const rows = await this.tp.db.category.findMany({
      where: { systemKind: null },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { dishes: { where: notArchived } } } },
    });
    return rows.map((c) => ({
      id: c.id,
      name: c.name,
      sortOrder: c.sortOrder,
      active: c.active,
      dishCount: c._count.dishes,
    }));
  }

  async createCategory(dto: CreateCategoryDto): Promise<CategoryDto> {
    const sortOrder = (await this.tp.db.category.count()) + 1;
    const c = await withUniqueName(
      () =>
        this.tp.db.category.create({
          data: { restaurantId: requireRestaurantId(), name: dto.name, sortOrder },
        }),
      'Ya existe una categoría con ese nombre.',
    );
    this.changed();
    return { id: c.id, name: c.name, sortOrder: c.sortOrder, active: c.active, dishCount: 0 };
  }

  async updateCategory(id: string, dto: UpdateCategoryDto): Promise<CategoryDto> {
    await this.findCategory(id);
    await withUniqueName(
      () => this.tp.db.category.update({ where: { id }, data: dto }),
      'Ya existe una categoría con ese nombre.',
    );
    this.changed();
    return (await this.categories()).find((c) => c.id === id)!;
  }

  async reorderCategories(ids: string[]): Promise<CategoryDto[]> {
    await this.assertAll('category', ids);
    await this.tp.db.$transaction(
      ids.map((id, i) => this.tp.db.category.update({ where: { id }, data: { sortOrder: i + 1 } })),
    );
    this.changed();
    return this.categories();
  }

  // ─────────── Platos ───────────

  async dishes(includeArchived: boolean): Promise<DishDto[]> {
    const rows = await this.tp.db.dish.findMany({
      where: includeArchived ? { systemKind: null } : notArchived,
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return rows.map(toDishDto);
  }

  async createDish(dto: CreateDishDto): Promise<DishDto> {
    await this.assertReferences(dto.categoryId, dto.stationId);
    const extraStationIds = await this.checkExtraStations(dto.stationId, dto.extraStationIds);
    const sortOrder =
      (await this.tp.db.dish.count({ where: { categoryId: dto.categoryId, ...notArchived } })) + 1;
    const d = await this.tp.db.dish.create({
      data: {
        restaurantId: requireRestaurantId(),
        categoryId: dto.categoryId,
        stationId: dto.stationId,
        extraStationIds,
        name: dto.name,
        description: dto.description ?? '',
        ingredients: dto.ingredients ?? [],
        quickNotes: dto.quickNotes ?? [],
        optionGroups: optionGroupsJson(dto.optionGroups),
        priceCents: dto.priceCents,
        ivaRateBp: dto.ivaRateBp ?? null,
        photoUrl: dto.photoUrl ?? null,
        available: dto.available ?? true,
        sortOrder,
      },
    });
    this.changed();
    return toDishDto(d);
  }

  async updateDish(id: string, dto: UpdateDishDto): Promise<DishDto> {
    const current = await this.findDish(id);
    if (current.archivedAt)
      throw new ConflictException('El plato está archivado. Restáuralo para editarlo.');
    await this.assertReferences(dto.categoryId, dto.stationId);
    // Al cambiar la estación principal se revisan de nuevo las adicionales (no pueden repetirla).
    const extraStationIds =
      dto.extraStationIds !== undefined || dto.stationId !== undefined
        ? await this.checkExtraStations(
            dto.stationId ?? current.stationId,
            dto.extraStationIds ?? current.extraStationIds,
          )
        : undefined;
    const d = await this.tp.db.dish.update({
      where: { id },
      data: {
        ...dto,
        optionGroups: optionGroupsJson(dto.optionGroups),
        ...(extraStationIds ? { extraStationIds } : {}),
      },
    });
    if (dto.available !== undefined && dto.available !== current.available) {
      await this.events.record(DomainEventType.PLATO_DISPONIBILIDAD, {
        dishId: id,
        name: d.name,
        available: d.available,
      });
    }
    this.changed({ dish: { id, available: d.available, archived: false } });
    return toDishDto(d);
  }

  /** Disponible / agotado. Lo pueden usar el dueño y la cocina. */
  async setAvailability(id: string, available: boolean): Promise<DishDto> {
    const current = await this.findDish(id);
    if (current.archivedAt) throw new NotFoundException('No se encontró el plato.');
    if (current.available === available) return toDishDto(current);
    const d = await this.tp.db.dish.update({ where: { id }, data: { available } });
    await this.events.record(DomainEventType.PLATO_DISPONIBILIDAD, {
      dishId: id,
      name: d.name,
      available,
    });
    this.changed({ dish: { id, available, archived: false } });
    return toDishDto(d);
  }

  /** Los platos no se borran (los pedidos históricos los referencian): se archivan. */
  async archiveDish(id: string): Promise<void> {
    const current = await this.findDish(id);
    if (current.archivedAt) return;
    await this.tp.db.dish.update({ where: { id }, data: { archivedAt: new Date() } });
    this.changed({ dish: { id, available: current.available, archived: true } });
  }

  /**
   * Eliminar un plato: si nunca se pidió, se borra por completo. Si ya se vendió (pedidos,
   * comprobantes y reportes lo usan), se archiva y queda oculto (se puede recuperar).
   */
  async deleteDish(id: string): Promise<DeleteResult> {
    const current = await this.findDish(id);
    try {
      await this.tp.db.dish.delete({ where: { id } });
      this.changed({ dish: { id, available: current.available, archived: true } });
      return { result: 'BORRADO' };
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2003')) throw e;
    }
    await this.tp.db.dish.update({
      where: { id },
      data: { deletedAt: new Date(), archivedAt: current.archivedAt ?? new Date() },
    });
    this.changed({ dish: { id, available: current.available, archived: true } });
    return { result: 'OCULTO' };
  }

  /** Recuperar un plato eliminado: vuelve como archivado (se restaura desde ahí). */
  async undeleteDish(id: string): Promise<DishDto> {
    await this.findDish(id);
    const d = await this.tp.db.dish.update({ where: { id }, data: { deletedAt: null } });
    this.changed();
    return toDishDto(d);
  }

  async restoreDish(id: string): Promise<DishDto> {
    const current = await this.findDish(id);
    // Un plato eliminado primero se recupera desde «Eliminados» (vuelve como archivado).
    if (current.deletedAt) throw new NotFoundException('No se encontró el plato.');
    const d = await this.tp.db.dish.update({ where: { id }, data: { archivedAt: null } });
    this.changed();
    return toDishDto(d);
  }

  async reorderDishes(ids: string[]): Promise<DishDto[]> {
    await this.assertAll('dish', ids);
    await this.tp.db.$transaction(
      ids.map((id, i) => this.tp.db.dish.update({ where: { id }, data: { sortOrder: i + 1 } })),
    );
    this.changed();
    return this.dishes(false);
  }

  // ─────────── Auxiliares ───────────

  private async findStation(id: string) {
    const s = await this.tp.db.station.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('No se encontró la estación.');
    return s;
  }

  private async findCategory(id: string) {
    const c = await this.tp.db.category.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('No se encontró la categoría.');
    return c;
  }

  private async findDish(id: string) {
    const d = await this.tp.db.dish.findUnique({ where: { id } });
    if (!d) throw new NotFoundException('No se encontró el plato.');
    return d;
  }

  /** Los platos más pedidos de los últimos 30 días (para ponerlos arriba en el menú del mesero). */
  async popular(limit = 8): Promise<PopularDishesResponse> {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const rows = await this.tp.db.orderItem.groupBy({
      by: ['dishId'],
      where: { parentItemId: null, status: { not: 'CANCELADO' }, createdAt: { gte: since } },
      _sum: { quantity: true },
      orderBy: { _sum: { quantity: 'desc' } },
      take: limit * 2,
    });
    // Solo platos que siguen en el menú (no archivados).
    const alive = new Set(
      (
        await this.tp.db.dish.findMany({
          where: { id: { in: rows.map((r) => r.dishId) }, archivedAt: null },
          select: { id: true },
        })
      ).map((d) => d.id),
    );
    return {
      dishIds: rows
        .map((r) => r.dishId)
        .filter((id) => alive.has(id))
        .slice(0, limit),
    };
  }

  /** La categoría y la estación deben existir en ESTE restaurante (y la estación estar activa). */
  private async assertReferences(categoryId?: string, stationId?: string): Promise<void> {
    if (categoryId && !(await this.tp.db.category.findUnique({ where: { id: categoryId } }))) {
      throw new BadRequestException('La categoría elegida no existe.');
    }
    if (stationId) {
      const s = await this.tp.db.station.findUnique({ where: { id: stationId } });
      if (!s) throw new BadRequestException('La estación elegida no existe.');
      if (!s.active) throw new BadRequestException('La estación elegida está desactivada.');
    }
  }

  /**
   * Estaciones adicionales de un plato: deben existir en ESTE restaurante, estar activas y no
   * repetir la principal. Devuelve la lista sin duplicados y en el orden recibido.
   */
  private async checkExtraStations(mainStationId: string, ids: string[] = []): Promise<string[]> {
    const unique = [...new Set(ids)].filter((id) => id !== mainStationId);
    if (unique.length === 0) return [];
    const found = await this.tp.db.station.findMany({
      where: { id: { in: unique }, active: true },
      select: { id: true },
    });
    if (found.length !== unique.length) {
      throw new BadRequestException('Alguna estación adicional no existe o está desactivada.');
    }
    return unique;
  }

  private async assertAll(model: 'station' | 'category' | 'dish', ids: string[]): Promise<void> {
    const where = { id: { in: ids } };
    const found =
      model === 'station'
        ? await this.tp.db.station.count({ where })
        : model === 'category'
          ? await this.tp.db.category.count({ where })
          : await this.tp.db.dish.count({ where });
    if (found !== ids.length)
      throw new BadRequestException('La lista incluye elementos que no existen.');
  }
}

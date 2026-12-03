import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type AuthUser,
  type DeliveryJobDto,
  type DeliveryZoneDto,
  type DeliveryZoneInput,
  type DeliveryOverviewDto,
  type DriverDto,
  localClock,
  LOCATION_STALE_MS,
  type DriverLocationInput,
  type LocationAck,
  MAX_DELIVERY_ZONES,
  type StoreOrderDto,
  type WebOrderDto,
} from '@dogui/shared';
import { type DeliveryZone } from '@prisma/client';
import { isUniqueViolation } from '../common/prisma-errors';
import { destinationOf } from './live-location';
import { requireRestaurantId } from '../tenancy/tenant-context';
import { TenantPrismaService } from '../tenancy/tenant-prisma.service';
import { TiendaOnlineService } from '../tienda-online/tienda-online.service';
import { WebOrdersService } from '../web-orders/web-orders.service';

const OPEN = ['CONFIRMADO', 'LISTO', 'ENVIADO'];

/** Zonas de reparto (dueño), repartidores y la pantalla de entregas del repartidor. */
@Injectable()
export class DeliveryService {
  constructor(
    private readonly tp: TenantPrismaService,
    private readonly store: TiendaOnlineService,
    private readonly web: WebOrdersService,
  ) {}

  // ─────────────────────────── Zonas ───────────────────────────

  async zones(): Promise<DeliveryZoneDto[]> {
    const rows = await this.tp.db.deliveryZone.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return rows.map(toZone);
  }

  async createZone(dto: DeliveryZoneInput): Promise<DeliveryZoneDto> {
    if ((await this.tp.db.deliveryZone.count()) >= MAX_DELIVERY_ZONES) {
      throw new BadRequestException(`Hasta ${MAX_DELIVERY_ZONES} zonas.`);
    }
    return this.saveZone(() =>
      this.tp.db.deliveryZone.create({
        data: {
          restaurantId: requireRestaurantId(),
          name: dto.name.trim(),
          feeCents: dto.feeCents,
          active: dto.active ?? true,
          sortOrder: dto.sortOrder ?? 0,
        },
      }),
    );
  }

  async updateZone(id: string, dto: Partial<DeliveryZoneInput>): Promise<DeliveryZoneDto> {
    await this.findZone(id);
    return this.saveZone(() =>
      this.tp.db.deliveryZone.update({
        where: { id },
        data: {
          name: dto.name?.trim(),
          feeCents: dto.feeCents,
          active: dto.active,
          sortOrder: dto.sortOrder,
        },
      }),
    );
  }

  /** Los pedidos guardan una copia del nombre de la zona: borrarla no cambia su historial. */
  async removeZone(id: string): Promise<void> {
    await this.findZone(id);
    await this.tp.db.deliveryZone.delete({ where: { id } });
  }

  private async findZone(id: string): Promise<DeliveryZone> {
    const z = await this.tp.db.deliveryZone.findUnique({ where: { id } });
    if (!z) throw new NotFoundException('No se encontró la zona.');
    return z;
  }

  private async saveZone(op: () => Promise<DeliveryZone>): Promise<DeliveryZoneDto> {
    try {
      return toZone(await op());
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('Ya tienes una zona con ese nombre.');
      throw e;
    }
  }

  // ─────────────────────────── Repartidores ───────────────────────────

  /**
   * Cómo va el reparto ahora (tienda y restaurante): pedidos por asignar y en camino, entregas
   * de hoy, efectivo que tienen los repartidores y quién comparte su ubicación.
   */
  async overview(): Promise<DeliveryOverviewDto> {
    const r = await this.tp.db.restaurant.findFirstOrThrow();
    const now = new Date();
    const { minute } = localClock(now, r.timezone);
    const today = new Date(now.getTime() - minute * 60_000 - now.getSeconds() * 1000);
    const [drivers, store, web, locations] = await Promise.all([
      this.drivers(),
      this.tp.db.storeOrder.findMany({
        where: {
          delivery: 'ENVIO',
          OR: [
            { status: { in: ['NUEVO', 'CONFIRMADO', 'LISTO', 'ENVIADO'] } },
            { deliveredAt: { gte: today } },
            { collectedAt: { not: null }, paidAt: null, status: { not: 'CANCELADO' } },
          ],
        },
        select: {
          status: true,
          driverId: true,
          deliveredAt: true,
          collectedAt: true,
          paidAt: true,
          totalCents: true,
        },
      }),
      this.tp.db.webOrder.findMany({
        where: {
          delivery: 'ENVIO',
          OR: [
            { status: { in: ['NUEVO', 'ACEPTADO', 'ENVIADO'] } },
            { deliveredAt: { gte: today } },
            { collectedAt: { not: null }, order: { status: { not: 'CERRADO' } } },
          ],
        },
        select: {
          status: true,
          driverId: true,
          deliveredAt: true,
          collectedAt: true,
          totalCents: true,
          order: { select: { status: true } },
        },
      }),
      this.tp.db.driverLocation.findMany({ select: { userId: true, updatedAt: true } }),
    ]);
    // Una sola forma para los dos tipos de pedido.
    const all = [
      ...store.map((o) => ({
        waiting: o.status === 'CONFIRMADO' || o.status === 'LISTO',
        toConfirm: o.status === 'NUEVO',
        onRoad: o.status === 'ENVIADO',
        driverId: o.driverId,
        deliveredToday: !!o.deliveredAt && o.deliveredAt >= today,
        pendingCash: o.collectedAt && !o.paidAt && o.status !== 'CANCELADO' ? o.totalCents : 0,
      })),
      ...web.map((o) => ({
        waiting: o.status === 'ACEPTADO',
        toConfirm: o.status === 'NUEVO',
        onRoad: o.status === 'ENVIADO',
        driverId: o.driverId,
        deliveredToday: !!o.deliveredAt && o.deliveredAt >= today,
        pendingCash: o.collectedAt && o.order?.status !== 'CERRADO' ? o.totalCents : 0,
      })),
    ];
    const loc = new Map(locations.map((l) => [l.userId, l.updatedAt]));
    // Quien atiende y se llevó un pedido («Lo llevo yo») también aparece en la lista.
    const known = new Set(drivers.map((d) => d.id));
    const others = [...new Set(all.map((o) => o.driverId))].filter(
      (id): id is string => !!id && !known.has(id),
    );
    const carriers = others.length
      ? [
          ...drivers,
          ...(await this.tp.db.user.findMany({
            where: { id: { in: others } },
            orderBy: { name: 'asc' },
            select: { id: true, name: true },
          })),
        ]
      : drivers;
    return {
      onlineEnabled: r.tiendaOnline,
      envioEnabled: r.tiendaEnvio,
      unassigned: all.filter((o) => o.waiting && !o.driverId).length,
      toConfirm: all.filter((o) => o.toConfirm).length,
      onRoad: all.filter((o) => o.onRoad).length,
      deliveredToday: all.filter((o) => o.deliveredToday).length,
      pendingCashCents: all.reduce((s, o) => s + o.pendingCash, 0),
      drivers: carriers.map((d) => {
        const mine = all.filter((o) => o.driverId === d.id);
        const at = loc.get(d.id);
        const age = at ? Math.round((now.getTime() - at.getTime()) / 1000) : null;
        return {
          id: d.id,
          name: d.name,
          waiting: mine.filter((o) => o.waiting).length,
          onRoad: mine.filter((o) => o.onRoad).length,
          deliveredToday: mine.filter((o) => o.deliveredToday).length,
          pendingCashCents: mine.reduce((s, o) => s + o.pendingCash, 0),
          locationAgeSec: age !== null && age * 1000 <= LOCATION_STALE_MS ? age : null,
        };
      }),
    };
  }

  async drivers(): Promise<DriverDto[]> {
    return this.tp.db.user.findMany({
      where: { role: 'REPARTIDOR', active: true, deletedAt: null },
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    });
  }

  /** Entregas abiertas del repartidor (el dueño ve todas las asignadas): tienda y restaurante. */
  async mine(actor: AuthUser): Promise<DeliveryJobDto[]> {
    const [store, web] = await Promise.all([this.storeJobs(actor), this.webJobs(actor)]);
    return [...store, ...web].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  private async webJobs(actor: AuthUser): Promise<DeliveryJobDto[]> {
    const rows = await this.web.driverRows(actor);
    return rows.map(({ row: o, lines }) => ({
      kind: 'RESTAURANTE',
      id: o.id,
      number: o.number,
      status: o.status as DeliveryJobDto['status'],
      kitchenReady: this.web.kitchenReady(o),
      customerName: o.customerName,
      phone: o.phone,
      address: o.address ?? '',
      reference: o.reference,
      destination: destinationOf(o),
      zoneName: o.zoneName,
      notes: o.notes,
      payment: o.payment as DeliveryJobDto['payment'],
      paid: o.order?.status === 'CERRADO',
      collected: !!o.collectedAt,
      totalCents: o.totalCents,
      items: lines.map((l) => ({
        name: l.options ? `${l.dishName} (${l.options})` : l.dishName,
        quantity: l.quantity,
      })),
      createdAt: o.createdAt.toISOString(),
      departedAt: o.departedAt?.toISOString() ?? null,
    }));
  }

  /** Sale con un pedido del restaurante (aunque la cocina no haya marcado todo listo). */
  async departWeb(id: string, actor: AuthUser): Promise<WebOrderDto> {
    await this.web.driverJob(id, actor, 'ACEPTADO');
    return this.web.advance(id, actor, { expect: 'ENVIADO' });
  }

  /** Entregado; si se paga al recibir, el repartidor confirma que cobró (caja lo registra luego). */
  async deliverWeb(id: string, collected: boolean, actor: AuthUser): Promise<WebOrderDto> {
    const w = await this.web.driverJob(id, actor, 'ENVIADO');
    const mustCollect = w.payment === 'AL_RECIBIR' && !w.paid && !w.collectedAt;
    if (mustCollect && !collected) {
      throw new BadRequestException('Cobra el pedido antes de marcarlo entregado.');
    }
    const done = await this.web.advance(id, actor, { expect: 'ENTREGADO', collected: mustCollect });
    await this.forgetIfIdle(actor);
    return done;
  }

  // ─────────────────────────── Ubicación en vivo ───────────────────────────

  /** Pedidos que el repartidor lleva ahora mismo (tienda y restaurante). */
  private async onRoad(userId: string): Promise<number> {
    const [s, w] = await Promise.all([
      this.tp.db.storeOrder.count({ where: { driverId: userId, status: 'ENVIADO' } }),
      this.tp.db.webOrder.count({ where: { driverId: userId, status: 'ENVIADO' } }),
    ]);
    return s + w;
  }

  /**
   * El celular del repartidor envía dónde está. Solo se guarda (la última, sin historial) si
   * lleva pedidos en camino; si no, se borra y se le dice que deje de enviar.
   */
  async updateLocation(actor: AuthUser, dto: DriverLocationInput): Promise<LocationAck> {
    if ((await this.onRoad(actor.id)) === 0) {
      await this.tp.db.driverLocation.deleteMany({ where: { userId: actor.id } });
      return { sharing: false };
    }
    const data = {
      lat: dto.lat,
      lng: dto.lng,
      accuracy: dto.accuracy ?? null,
      heading: dto.heading ?? null,
      speed: dto.speed ?? null,
    };
    await this.tp.db.driverLocation.upsert({
      where: { userId: actor.id },
      create: { restaurantId: requireRestaurantId(), userId: actor.id, ...data },
      update: data,
    });
    return { sharing: true };
  }

  /** Sin más pedidos en camino, su ubicación se borra al instante. */
  private async forgetIfIdle(actor: AuthUser): Promise<void> {
    if ((await this.onRoad(actor.id)) === 0) {
      await this.tp.db.driverLocation.deleteMany({ where: { userId: actor.id } });
    }
  }

  private async storeJobs(actor: AuthUser): Promise<DeliveryJobDto[]> {
    const rows = await this.tp.db.storeOrder.findMany({
      where: {
        delivery: 'ENVIO',
        status: { in: OPEN },
        ...(actor.role === 'DUENO' ? { driverId: { not: null } } : { driverId: actor.id }),
      },
      orderBy: { createdAt: 'asc' },
      take: 100,
      include: { items: true },
    });
    return rows.map((o) => ({
      kind: 'TIENDA',
      id: o.id,
      number: o.number,
      status: o.status as DeliveryJobDto['status'],
      kitchenReady: null,
      customerName: o.customerName,
      phone: o.phone,
      address: o.address ?? '',
      reference: o.reference,
      destination: destinationOf(o),
      zoneName: o.zoneName,
      notes: o.notes,
      payment: o.payment as DeliveryJobDto['payment'],
      paid: !!o.paidAt,
      collected: !!o.collectedAt,
      totalCents: o.totalCents,
      items: o.items.map((i) => ({
        name: i.variantLabel === 'Única' ? i.productName : `${i.productName} ${i.variantLabel}`,
        quantity: i.quantity,
      })),
      createdAt: o.createdAt.toISOString(),
      departedAt: o.departedAt?.toISOString() ?? null,
    }));
  }

  /** El repartidor sale con el pedido (pasa a «En camino»). */
  async depart(id: string, actor: AuthUser): Promise<StoreOrderDto> {
    await this.ownJob(id, actor, 'CONFIRMADO');
    return this.store.advance(id, actor, { expect: 'ENVIADO' });
  }

  /** Entregado; si se pagaba al recibir y el repartidor cobró, queda pagado. */
  async deliver(id: string, collected: boolean, actor: AuthUser): Promise<StoreOrderDto> {
    const o = await this.ownJob(id, actor, 'ENVIADO');
    const mustCollect = o.payment === 'AL_RECIBIR' && !o.paidAt && !o.collectedAt;
    if (mustCollect && !collected) {
      throw new BadRequestException('Cobra el pedido antes de marcarlo entregado.');
    }
    const done = await this.store.advance(id, actor, {
      expect: 'ENTREGADO',
      collected: mustCollect,
    });
    await this.forgetIfIdle(actor);
    return done;
  }

  private async ownJob(id: string, actor: AuthUser, status: string) {
    const o = await this.tp.db.storeOrder.findUnique({ where: { id } });
    if (!o || o.delivery !== 'ENVIO') throw new NotFoundException('No se encontró la entrega.');
    if (actor.role !== 'DUENO' && o.driverId !== actor.id) {
      throw new ForbiddenException('Esta entrega es de otro repartidor.');
    }
    if (o.status !== status)
      throw new ConflictException('El pedido cambió. Actualiza la pantalla.');
    return o;
  }
}

function toZone(z: DeliveryZone): DeliveryZoneDto {
  return { id: z.id, name: z.name, feeCents: z.feeCents, active: z.active, sortOrder: z.sortOrder };
}

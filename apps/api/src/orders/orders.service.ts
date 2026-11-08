import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type AuthUser,
  calculateBill,
  DomainEventType,
  type KdsItemCancelledPayload,
  type KdsTicketPayload,
  type OrderDto,
  type OrderUpdatedPayload,
  SocketEvents,
  splitByStation,
  type TableOverviewDto,
} from '@dogui/shared';
import { type ItemStatus, type Prisma } from '@prisma/client';
import { isUniqueViolation } from '../common/prisma-errors';
import { DomainEventsService } from '../events/domain-events.service';
import { RealtimeService } from '../realtime/realtime.service';
import { requireRestaurantId } from '../tenancy/tenant-context';
import { type TenantClient, TenantPrismaService } from '../tenancy/tenant-prisma.service';

type BillsTx = Parameters<Parameters<TenantClient['$transaction']>[0]>[0];
import { type CreateOrderDto, type NewItemDto } from './orders.dto';

const ORDER_INCLUDE = {
  table: true,
  waiter: { select: { id: true, name: true } },
  rounds: { orderBy: { number: 'asc' }, include: { sentBy: { select: { name: true } } } },
  items: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    include: {
      station: { select: { name: true } },
      round: { select: { number: true } },
      cancelledBy: { select: { name: true } },
    },
  },
} satisfies Prisma.OrderInclude;

type OrderWithRelations = Prisma.OrderGetPayload<{ include: typeof ORDER_INCLUDE }>;

const OPEN = { status: { not: 'CERRADO' as const } };

/** Estados en los que el ítem ya llegó a cocina: cancelarlo requiere dueño o cajero y motivo. */
const STARTED: ItemStatus[] = ['EN_PREPARACION', 'LISTO', 'ENTREGADO'];

@Injectable()
export class OrdersService {
  constructor(
    private readonly tp: TenantPrismaService,
    private readonly realtime: RealtimeService,
    private readonly events: DomainEventsService,
  ) {}

  // ─────────────────────────── Lecturas ───────────────────────────

  /** Mesas activas con su estado (derivado del pedido abierto) y un resumen del pedido. */
  async overview(): Promise<TableOverviewDto[]> {
    const [tables, orders] = await Promise.all([
      this.tp.db.diningTable.findMany({
        where: { active: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
      this.tp.db.order.findMany({
        where: OPEN,
        include: {
          waiter: { select: { name: true } },
          items: { select: { status: true, unitPriceCents: true, quantity: true } },
        },
      }),
    ]);
    const byTable = new Map(orders.map((o) => [o.tableId, o]));
    return tables.map((t) => {
      const o = byTable.get(t.id);
      if (!o) return { id: t.id, name: t.name, capacity: t.capacity, status: 'LIBRE', order: null };
      const counts = { PENDIENTE: 0, EN_PREPARACION: 0, LISTO: 0, ENTREGADO: 0 };
      let totalCents = 0;
      for (const i of o.items) {
        if (i.status === 'CANCELADO') continue;
        counts[i.status] += i.quantity;
        totalCents += i.unitPriceCents * i.quantity;
      }
      return {
        id: t.id,
        name: t.name,
        capacity: t.capacity,
        status: o.status === 'POR_COBRAR' ? 'POR_COBRAR' : 'OCUPADA',
        order: {
          id: o.id,
          number: o.number,
          status: o.status,
          waiterId: o.waiterId,
          waiterName: o.waiter.name,
          guests: o.guests,
          openedAt: o.openedAt.toISOString(),
          billRequestedAt: o.billRequestedAt?.toISOString() ?? null,
          counts,
          totalCents,
        },
      };
    });
  }

  async detail(id: string): Promise<OrderDto> {
    const order = await this.tp.db.order.findUnique({ where: { id }, include: ORDER_INCLUDE });
    if (!order) throw new NotFoundException('No se encontró el pedido.');
    return this.toDto(order);
  }

  async openOrderForTable(tableId: string): Promise<OrderDto | null> {
    const order = await this.tp.db.order.findFirst({ where: { tableId, ...OPEN } });
    return order ? this.detail(order.id) : null;
  }

  // ─────────────────────────── Abrir pedido ───────────────────────────

  /**
   * Abre la mesa con la primera ronda. Idempotente por `clientId`: si el dispositivo reintenta
   * (por ejemplo al volver la conexión), devuelve el pedido ya creado sin duplicarlo.
   */
  async create(
    dto: CreateOrderDto,
    actor: AuthUser,
  ): Promise<{ order: OrderDto; created: boolean }> {
    const existing = await this.tp.db.order.findFirst({ where: { clientId: dto.clientId } });
    if (existing) return { order: await this.detail(existing.id), created: false };

    const table = await this.tp.db.diningTable.findUnique({ where: { id: dto.tableId } });
    if (!table || !table.active) throw new NotFoundException('No se encontró la mesa.');
    const lines = await this.resolveItems(dto.items);
    const restaurantId = requireRestaurantId();

    let orderId: string;
    try {
      orderId = await this.tp.db.$transaction(async (tx) => {
        const { orderSeq } = await tx.restaurant.update({
          where: { id: restaurantId },
          data: { orderSeq: { increment: 1 } },
        });
        const order = await tx.order.create({
          data: {
            restaurantId,
            clientId: dto.clientId,
            number: orderSeq,
            tableId: table.id,
            waiterId: actor.id,
            guests: dto.guests ?? null,
          },
        });
        const round = await tx.orderRound.create({
          data: {
            restaurantId,
            orderId: order.id,
            clientId: dto.roundClientId,
            number: 1,
            sentById: actor.id,
          },
        });
        await tx.orderItem.createMany({ data: this.itemRows(lines, order.id, round.id, actor.id) });
        await this.events.record(
          DomainEventType.PEDIDO_CREADO,
          {
            orderId: order.id,
            number: orderSeq,
            tableId: table.id,
            guests: dto.guests ?? null,
            items: lines.length,
          },
          tx,
        );
        return order.id;
      });
    } catch (e) {
      if (isUniqueViolation(e, 'clientId')) {
        // Dos envíos simultáneos del mismo pedido: gana el primero.
        const again = await this.tp.db.order.findFirst({ where: { clientId: dto.clientId } });
        if (again) return { order: await this.detail(again.id), created: false };
      }
      if (isUniqueViolation(e)) {
        throw new ConflictException(
          `${table.name} ya tiene un pedido abierto. Actualiza la pantalla.`,
        );
      }
      throw e;
    }

    const order = await this.detail(orderId);
    this.notifyOrder(order);
    this.notifyStations(order, order.rounds[0]!.id);
    return { order, created: true };
  }

  // ─────────────────────────── Nueva ronda ───────────────────────────

  async addRound(
    orderId: string,
    dto: { clientId: string; items: NewItemDto[] },
    actor: AuthUser,
  ): Promise<{ order: OrderDto; created: boolean }> {
    const existingRound = await this.tp.db.orderRound.findFirst({
      where: { clientId: dto.clientId },
    });
    if (existingRound) {
      if (existingRound.orderId !== orderId) {
        throw new ConflictException('Esa ronda ya se envió a otro pedido.');
      }
      return { order: await this.detail(orderId), created: false };
    }

    const order = await this.tp.db.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('No se encontró el pedido.');
    if (order.status === 'CERRADO') throw new ConflictException('El pedido ya está cerrado.');
    const lines = await this.resolveItems(dto.items);
    const restaurantId = requireRestaurantId();

    let roundId: string;
    try {
      roundId = await this.tp.db.$transaction(async (tx) => {
        await this.invalidateOpenBills(orderId, tx);
        const last = await tx.orderRound.aggregate({ where: { orderId }, _max: { number: true } });
        const number = (last._max.number ?? 0) + 1;
        const round = await tx.orderRound.create({
          data: { restaurantId, orderId, clientId: dto.clientId, number, sentById: actor.id },
        });
        await tx.orderItem.createMany({ data: this.itemRows(lines, orderId, round.id, actor.id) });
        // Si ya habían pedido la cuenta y piden algo más, la mesa vuelve a "ocupada".
        if (order.status === 'POR_COBRAR') {
          await tx.order.update({
            where: { id: orderId },
            data: { status: 'ABIERTO', billRequestedAt: null },
          });
        }
        await this.events.record(
          DomainEventType.RONDA_ENVIADA,
          { orderId, roundId: round.id, number, items: lines.length },
          tx,
        );
        return round.id;
      });
    } catch (e) {
      if (isUniqueViolation(e, 'clientId'))
        return { order: await this.detail(orderId), created: false };
      if (isUniqueViolation(e)) {
        throw new ConflictException('Se enviaron dos rondas a la vez. Intenta de nuevo.');
      }
      throw e;
    }

    const updated = await this.detail(orderId);
    this.notifyOrder(updated);
    this.notifyStations(updated, roundId);
    return { order: updated, created: true };
  }

  // ─────────────────────────── Cancelar ítem ───────────────────────────

  /**
   * PENDIENTE: el mesero puede cancelar libremente (el motivo es opcional).
   * EN_PREPARACION / LISTO / ENTREGADO: solo dueño o cajero, con motivo obligatorio.
   */
  async cancelItem(itemId: string, reason: string | undefined, actor: AuthUser): Promise<OrderDto> {
    const item = await this.tp.db.orderItem.findUnique({
      where: { id: itemId },
      include: { order: true },
    });
    if (!item) throw new NotFoundException('No se encontró el plato del pedido.');
    if (item.order.status === 'CERRADO') throw new ConflictException('El pedido ya está cerrado.');
    if (item.status === 'CANCELADO') throw new ConflictException('Ese plato ya estaba cancelado.');

    const started = STARTED.includes(item.status);
    if (started && actor.role !== 'DUENO' && actor.role !== 'CAJERO') {
      throw new ForbiddenException(
        'El plato ya está en preparación: solo el dueño o el cajero pueden cancelarlo.',
      );
    }
    if (started && !reason) {
      throw new BadRequestException('Indica el motivo de la cancelación.');
    }
    const finalReason = reason ?? 'Antes de prepararse';

    await this.tp.db.$transaction(async (tx) => {
      await this.invalidateOpenBills(item.orderId, tx);
      // Solo se cancela si nadie cambió el estado mientras tanto.
      const { count } = await tx.orderItem.updateMany({
        where: { id: itemId, status: item.status },
        data: {
          status: 'CANCELADO',
          cancelledAt: new Date(),
          cancelledById: actor.id,
          cancelReason: finalReason,
          billId: null,
        },
      });
      if (count === 0)
        throw new ConflictException('El plato cambió de estado. Actualiza la pantalla.');
    });

    await this.events.record(DomainEventType.ITEM_CANCELADO, {
      orderId: item.orderId,
      itemId,
      dishName: item.dishName,
      quantity: item.quantity,
      unitPriceCents: item.unitPriceCents,
      previousStatus: item.status,
      reason: finalReason,
    });

    const payload: KdsItemCancelledPayload = {
      orderId: item.orderId,
      roundId: item.roundId,
      stationId: item.stationId,
      itemId,
      dishName: item.dishName,
      quantity: item.quantity,
      reason: finalReason,
    };
    this.realtime.toStation(item.stationId, SocketEvents.KDS_ITEM_CANCELLED, payload);
    const order = await this.detail(item.orderId);
    this.notifyOrder(order);
    return order;
  }

  // ─────────────────────────── Mover, pedir cuenta, liberar ───────────────────────────

  async move(orderId: string, tableId: string): Promise<OrderDto> {
    const order = await this.tp.db.order.findUnique({
      where: { id: orderId },
      include: { table: true },
    });
    if (!order) throw new NotFoundException('No se encontró el pedido.');
    if (order.status === 'CERRADO') throw new ConflictException('El pedido ya está cerrado.');
    if (order.tableId === tableId) return this.detail(orderId);
    const target = await this.tp.db.diningTable.findUnique({ where: { id: tableId } });
    if (!target || !target.active)
      throw new NotFoundException('No se encontró la mesa de destino.');

    try {
      await this.tp.db.order.update({ where: { id: orderId }, data: { tableId } });
    } catch (e) {
      if (isUniqueViolation(e))
        throw new ConflictException(`${target.name} está ocupada. Elige una mesa libre.`);
      throw e;
    }
    await this.events.record(DomainEventType.PEDIDO_MOVIDO, {
      orderId,
      fromTableId: order.tableId,
      fromTable: order.table.name,
      toTableId: tableId,
      toTable: target.name,
    });
    const updated = await this.detail(orderId);
    this.notifyOrder(updated, order.tableId);
    return updated;
  }

  async requestBill(orderId: string): Promise<OrderDto> {
    const order = await this.tp.db.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });
    if (!order) throw new NotFoundException('No se encontró el pedido.');
    if (order.status === 'CERRADO') throw new ConflictException('El pedido ya está cerrado.');
    if (order.status === 'POR_COBRAR') return this.detail(orderId);
    if (!order.items.some((i) => i.status !== 'CANCELADO')) {
      throw new ConflictException('El pedido no tiene platos para cobrar.');
    }
    await this.tp.db.order.update({
      where: { id: orderId },
      data: { status: 'POR_COBRAR', billRequestedAt: new Date() },
    });
    await this.events.record(DomainEventType.CUENTA_SOLICITADA, { orderId });
    const updated = await this.detail(orderId);
    this.notifyOrder(updated);
    return updated;
  }

  /** Libera la mesa cuando no quedó nada por cobrar (todo cancelado o sin platos). */
  async closeEmpty(orderId: string): Promise<OrderDto> {
    const order = await this.tp.db.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });
    if (!order) throw new NotFoundException('No se encontró el pedido.');
    if (order.status === 'CERRADO') return this.detail(orderId);
    if (order.items.some((i) => i.status !== 'CANCELADO')) {
      throw new ConflictException('El pedido tiene platos por cobrar: debe cerrarse en caja.');
    }
    await this.tp.db.order.update({
      where: { id: orderId },
      data: { status: 'CERRADO', closedAt: new Date() },
    });
    const updated = await this.detail(orderId);
    this.notifyOrder(updated);
    return updated;
  }

  // ─────────────────────────── Auxiliares ───────────────────────────

  /**
   * Cambiar los platos de un pedido con la cuenta ya generada: si nada se cobró, la división se
   * descarta (caja la vuelve a generar con los platos nuevos); si alguna parte ya se cobró, no se
   * permite, para que lo cobrado y lo consumido no dejen de cuadrar.
   */
  private async invalidateOpenBills(orderId: string, tx: BillsTx): Promise<void> {
    const bills = await tx.bill.findMany({ where: { orderId }, select: { status: true } });
    if (bills.some((b) => b.status === 'PAGADA')) {
      throw new ConflictException(
        'Ya se cobró una parte de esta cuenta: no se pueden cambiar los platos. Abre otro pedido.',
      );
    }
    if (bills.length > 0) {
      await tx.orderItem.updateMany({ where: { orderId }, data: { billId: null } });
      await tx.bill.deleteMany({ where: { orderId, status: 'ABIERTA' } });
    }
  }

  /** Valida los platos (del restaurante, no archivados, disponibles) y copia nombre y precio. */
  private async resolveItems(items: NewItemDto[]) {
    const clientIds = new Set(items.map((i) => i.clientId));
    if (clientIds.size !== items.length)
      throw new BadRequestException('Hay ítems repetidos en el envío.');

    const ids = [...new Set(items.map((i) => i.dishId))];
    const dishes = await this.tp.db.dish.findMany({ where: { id: { in: ids } } });
    const byId = new Map(dishes.map((d) => [d.id, d]));
    const missing = ids.filter((id) => !byId.get(id) || byId.get(id)!.archivedAt);
    if (missing.length > 0) {
      throw new BadRequestException('Algún plato ya no existe en el menú. Actualiza el menú.');
    }
    const unavailable = dishes.filter((d) => !d.available).map((d) => d.name);
    if (unavailable.length > 0) {
      throw new ConflictException(`Agotado: ${unavailable.join(', ')}. Quítalo del pedido.`);
    }
    return items.map((i) => {
      const d = byId.get(i.dishId)!;
      return { ...i, dishName: d.name, unitPriceCents: d.priceCents, stationId: d.stationId };
    });
  }

  private itemRows(
    lines: Awaited<ReturnType<OrdersService['resolveItems']>>,
    orderId: string,
    roundId: string,
    actorId: string,
  ): Prisma.OrderItemCreateManyInput[] {
    const restaurantId = requireRestaurantId();
    const now = Date.now();
    return lines.map((l, i) => ({
      restaurantId,
      orderId,
      roundId,
      clientId: l.clientId,
      dishId: l.dishId,
      stationId: l.stationId,
      dishName: l.dishName,
      unitPriceCents: l.unitPriceCents,
      quantity: l.quantity,
      notes: l.notes ?? null,
      createdById: actorId,
      // Un milisegundo de diferencia conserva el orden en que se pidieron.
      createdAt: new Date(now + i),
    }));
  }

  private notifyOrder(order: OrderDto, fromTableId?: string): void {
    const payload: OrderUpdatedPayload = { orderId: order.id, tableId: order.tableId, fromTableId };
    this.realtime.toRestaurant(SocketEvents.ORDER_UPDATED, payload);
  }

  /** Envía a cada estación SOLO su parte de la ronda (la "división" del pedido). */
  private notifyStations(order: OrderDto, roundId: string): void {
    const round = order.rounds.find((r) => r.id === roundId)!;
    const items = order.items.filter((i) => i.roundId === roundId);
    for (const group of splitByStation(items)) {
      const ticket: KdsTicketPayload = {
        orderId: order.id,
        orderNumber: order.number,
        tableName: order.tableName,
        waiterName: order.waiterName,
        roundId,
        roundNumber: round.number,
        stationId: group.stationId,
        sentAt: round.sentAt,
        items: group.items.map((i) => ({
          id: i.id,
          dishName: i.dishName,
          quantity: i.quantity,
          notes: i.notes,
          status: i.status,
        })),
      };
      this.realtime.toStation(group.stationId, SocketEvents.KDS_TICKET_NEW, ticket);
    }
  }

  private async toDto(o: OrderWithRelations): Promise<OrderDto> {
    const r = await this.tp.db.restaurant.findFirstOrThrow();
    const billable = o.items.filter((i) => i.status !== 'CANCELADO');
    return {
      id: o.id,
      clientId: o.clientId,
      number: o.number,
      tableId: o.tableId,
      tableName: o.table.name,
      waiterId: o.waiterId,
      waiterName: o.waiter.name,
      status: o.status,
      guests: o.guests,
      openedAt: o.openedAt.toISOString(),
      billRequestedAt: o.billRequestedAt?.toISOString() ?? null,
      closedAt: o.closedAt?.toISOString() ?? null,
      rounds: o.rounds.map((rd) => ({
        id: rd.id,
        number: rd.number,
        sentAt: rd.sentAt.toISOString(),
        sentByName: rd.sentBy.name,
      })),
      items: o.items.map((i) => ({
        id: i.id,
        clientId: i.clientId,
        roundId: i.roundId,
        roundNumber: i.round.number,
        dishId: i.dishId,
        dishName: i.dishName,
        stationId: i.stationId,
        stationName: i.station.name,
        unitPriceCents: i.unitPriceCents,
        quantity: i.quantity,
        notes: i.notes,
        status: i.status,
        createdAt: i.createdAt.toISOString(),
        preparingAt: i.preparingAt?.toISOString() ?? null,
        readyAt: i.readyAt?.toISOString() ?? null,
        deliveredAt: i.deliveredAt?.toISOString() ?? null,
        cancelledAt: i.cancelledAt?.toISOString() ?? null,
        cancelReason: i.cancelReason,
        cancelledByName: i.cancelledBy?.name ?? null,
      })),
      totals: calculateBill(billable, {
        ivaRateBp: r.ivaRateBp,
        pricesIncludeIva: r.pricesIncludeIva,
        serviceEnabled: r.serviceEnabled,
        serviceRateBp: r.serviceRateBp,
      }),
    };
  }
}

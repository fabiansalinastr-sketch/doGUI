import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type AuthUser,
  canKdsTransition,
  combinedStatus,
  DomainEventType,
  type KdsChange,
  type KdsTargetStatus,
  type KdsTicketDto,
  type OrderUpdatedPayload,
  type ReadyItemDto,
  SocketEvents,
  UNDO_WINDOW_SECONDS,
  type WaiterItemReadyPayload,
  type WaiterReadyUndonePayload,
} from '@dogui/shared';
import { type ItemStatus, type Prisma } from '@prisma/client';
import { DomainEventsService } from '../events/domain-events.service';
import { RealtimeService } from '../realtime/realtime.service';
import { PushService } from '../push/push.module';
import { TenantPrismaService } from '../tenancy/tenant-prisma.service';

const ITEM_WITH_ORDER = {
  order: { include: { table: true, waiter: { select: { name: true } } } },
  round: { select: { number: true, sentAt: true } },
  station: { select: { name: true } },
} satisfies Prisma.OrderItemInclude;

type ItemWithOrder = Prisma.OrderItemGetPayload<{ include: typeof ITEM_WITH_ORDER }>;

/** Una tarjeta sigue en pantalla mientras tenga algo por preparar. */
const ACTIVE: ItemStatus[] = ['PENDIENTE', 'EN_PREPARACION'];

@Injectable()
export class KdsService {
  constructor(
    private readonly tp: TenantPrismaService,
    private readonly realtime: RealtimeService,
    private readonly push: PushService,
    private readonly events: DomainEventsService,
  ) {}

  // ─────────────────────────── Pantalla de cocina ───────────────────────────

  /** Tarjetas (ronda × estación) con algo pendiente o en preparación, de la más antigua a la más nueva. */
  async tickets(stationId: string): Promise<KdsTicketDto[]> {
    const station = await this.tp.db.station.findUnique({ where: { id: stationId } });
    if (!station) throw new NotFoundException('No se encontró la estación.');

    const activeRounds = await this.tp.db.orderItem.findMany({
      where: { stationId, status: { in: ACTIVE }, order: { status: { not: 'CERRADO' } } },
      select: { roundId: true },
      distinct: ['roundId'],
    });
    if (activeRounds.length === 0) return [];

    const items = await this.tp.db.orderItem.findMany({
      where: { stationId, roundId: { in: activeRounds.map((r) => r.roundId) } },
      include: ITEM_WITH_ORDER,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });

    const tickets = new Map<string, KdsTicketDto>();
    for (const i of items) {
      let t = tickets.get(i.roundId);
      if (!t) {
        t = {
          key: `${i.roundId}:${stationId}`,
          orderId: i.orderId,
          orderNumber: i.order.number,
          tableName: i.order.table.name,
          guestName: i.order.guestName,
          waiterName: i.order.waiter.name,
          roundId: i.roundId,
          roundNumber: i.round.number,
          stationId,
          sentAt: i.round.sentAt.toISOString(),
          items: [],
        };
        tickets.set(i.roundId, t);
      }
      t.items.push({
        id: i.id,
        dishName: i.dishName,
        quantity: i.quantity,
        notes: i.notes,
        options: i.optionsLabel,
        status: i.status,
        createdAt: i.createdAt.toISOString(),
        preparingAt: i.preparingAt?.toISOString() ?? null,
        readyAt: i.readyAt?.toISOString() ?? null,
        cancelReason: i.cancelReason,
      });
    }
    return [...tickets.values()].sort((a, b) => a.sentAt.localeCompare(b.sentAt));
  }

  /**
   * Marca ítems "En preparación" o "Listo". Todos deben poder pasar al estado pedido; si alguno
   * no puede (ya listo, cancelado…), no se cambia ninguno.
   */
  async setStatus(itemIds: string[], to: KdsTargetStatus, actor: AuthUser): Promise<KdsChange[]> {
    const items = await this.loadItems(itemIds);
    const blocked = items.filter((i) => !canKdsTransition(i.status, to));
    if (blocked.length > 0) {
      const names = blocked.map(
        (i) =>
          `${i.dishName} (${i.status === 'CANCELADO' ? 'cancelado' : i.status.toLowerCase().replace('_', ' ')})`,
      );
      throw new ConflictException(
        `No se puede marcar: ${names.join(', ')}. Actualiza la pantalla.`,
      );
    }
    const closed = items.find((i) => i.order.status === 'CERRADO');
    if (closed) throw new ConflictException('El pedido ya está cerrado.');

    const now = new Date();
    const changes: KdsChange[] = items.map((i) => ({ itemId: i.id, from: i.status, to }));

    await this.tp.db.$transaction(async (tx) => {
      for (const from of ['PENDIENTE', 'EN_PREPARACION'] as const) {
        const ids = items.filter((i) => i.status === from).map((i) => i.id);
        if (ids.length === 0) continue;
        const data: Prisma.OrderItemUncheckedUpdateManyInput = { status: to };
        if (from === 'PENDIENTE')
          Object.assign(data, { preparingAt: now, preparingById: actor.id });
        if (to === 'LISTO') Object.assign(data, { readyAt: now, readyById: actor.id });
        // Condicionado al estado leído: si otra pantalla se adelantó, se aborta todo.
        const { count } = await tx.orderItem.updateMany({
          where: { id: { in: ids }, status: from },
          data,
        });
        if (count !== ids.length) {
          throw new ConflictException('Algún plato cambió de estado en otra pantalla. Actualiza.');
        }
      }
      for (const i of items) {
        const startedAt = i.preparingAt ?? now;
        await this.events.record(
          to === 'LISTO' ? DomainEventType.ITEM_LISTO : DomainEventType.ITEM_EN_PREPARACION,
          {
            orderId: i.orderId,
            itemId: i.id,
            stationId: i.stationId,
            dishName: i.dishName,
            quantity: i.quantity,
            // Tiempos para el análisis: espera antes de empezar y tiempo de preparación.
            waitSeconds: Math.round((startedAt.getTime() - i.createdAt.getTime()) / 1000),
            ...(to === 'LISTO'
              ? { prepSeconds: Math.round((now.getTime() - startedAt.getTime()) / 1000) }
              : {}),
          },
          tx,
        );
      }
    });

    await this.notify(items, changes);
    return changes;
  }

  /**
   * Deshace un toque reciente (dentro de UNDO_WINDOW_SECONDS): devuelve cada ítem al estado
   * anterior, solo si sigue en el estado que dejó ese toque.
   */
  async undo(changes: KdsChange[]): Promise<KdsChange[]> {
    const items = await this.loadItems(changes.map((c) => c.itemId));
    const byId = new Map(items.map((i) => [i.id, i]));
    const limit = Date.now() - UNDO_WINDOW_SECONDS * 1000;

    for (const c of changes) {
      const i = byId.get(c.itemId)!;
      const validPair =
        (c.to === 'EN_PREPARACION' && c.from === 'PENDIENTE') ||
        (c.to === 'LISTO' && (c.from === 'PENDIENTE' || c.from === 'EN_PREPARACION'));
      if (!validPair) throw new BadRequestException('Ese cambio no se puede deshacer.');
      const at = c.to === 'LISTO' ? i.readyAt : i.preparingAt;
      if (i.status !== c.to || !at) {
        throw new ConflictException(`${i.dishName} ya cambió de estado; no se puede deshacer.`);
      }
      if (at.getTime() < limit) {
        throw new ConflictException(
          'Pasó el tiempo para deshacer. Cambia el estado desde la tarjeta.',
        );
      }
    }

    await this.tp.db.$transaction(async (tx) => {
      for (const c of changes) {
        const data: Prisma.OrderItemUncheckedUpdateManyInput = { status: c.from };
        if (c.to === 'LISTO') Object.assign(data, { readyAt: null, readyById: null });
        if (c.from === 'PENDIENTE') Object.assign(data, { preparingAt: null, preparingById: null });
        const { count } = await tx.orderItem.updateMany({
          where: { id: c.itemId, status: c.to },
          data,
        });
        if (count !== 1) throw new ConflictException('Algún plato cambió de estado. Actualiza.');
      }
    });

    const reverted = changes.map((c) => ({ itemId: c.itemId, from: c.to, to: c.from }));
    await this.notify(items, reverted);
    return reverted;
  }

  // ─────────────────────────── Mesero ───────────────────────────

  /** Platos listos esperando ser llevados (de todo el restaurante; la web filtra "mis mesas"). */
  async readyItems(): Promise<ReadyItemDto[]> {
    const ready = await this.tp.db.orderItem.findMany({
      where: { status: 'LISTO', order: { status: { not: 'CERRADO' } } },
      select: { id: true, parentItemId: true },
    });
    const groups = await this.loadGroups(ready.map((i) => i.parentItemId ?? i.id));
    return groups
      .filter((g) => combinedStatus(g.rows.map((r) => r.status)) === 'LISTO')
      .map(({ main: i, rows }) => ({
        id: i.id,
        orderId: i.orderId,
        orderNumber: i.order.number,
        tableId: i.order.tableId,
        tableName: i.order.table.name,
        waiterId: i.order.waiterId,
        dishName: i.dishName,
        quantity: i.quantity,
        notes: i.notes,
        options: i.optionsLabel,
        stationName: rows.map((r) => r.station.name).join(' y '),
        readyAt: new Date(
          Math.max(...rows.map((r) => (r.readyAt ?? r.updatedAt).getTime())),
        ).toISOString(),
      }))
      .sort((a, b) => a.readyAt.localeCompare(b.readyAt));
  }

  /** El mesero llevó los platos a la mesa: LISTO → ENTREGADO. */
  async deliver(itemIds: string[], actor: AuthUser): Promise<number> {
    const asked = await this.loadItems(itemIds);
    // Se entrega el plato completo aunque llegue el id de una de sus partes.
    const groups = await this.loadGroups(asked.map((i) => i.parentItemId ?? i.id));
    // Idempotente: lo que ya estaba entregado (otro dispositivo, o un reenvío sin conexión) se
    // ignora. Solo es error intentar entregar algo que todavía no está listo en todas sus
    // estaciones.
    const notReady = groups.filter((g) => {
      const st = combinedStatus(g.rows.map((r) => r.status));
      return st !== 'LISTO' && st !== 'ENTREGADO';
    });
    if (notReady.length > 0) {
      throw new ConflictException(
        `Solo se entregan platos listos: ${notReady.map((g) => g.main.dishName).join(', ')}.`,
      );
    }
    const pending = groups.filter((g) => g.rows.some((r) => r.status === 'LISTO'));
    const items = pending.flatMap((g) => g.rows.filter((r) => r.status === 'LISTO'));
    if (items.length === 0) return 0;
    const now = new Date();
    await this.tp.db.$transaction(async (tx) => {
      const { count } = await tx.orderItem.updateMany({
        where: { id: { in: items.map((i) => i.id) }, status: 'LISTO' },
        data: { status: 'ENTREGADO', deliveredAt: now, deliveredById: actor.id },
      });
      if (count !== items.length)
        throw new ConflictException('Algún plato cambió de estado. Actualiza.');
      for (const { main, rows } of pending) {
        const readyAt = Math.max(...rows.map((r) => (r.readyAt ?? now).getTime()));
        await this.events.record(
          DomainEventType.ITEM_ENTREGADO,
          {
            orderId: main.orderId,
            itemId: main.id,
            waitingSeconds: Math.round((now.getTime() - readyAt) / 1000),
          },
          tx,
        );
      }
    });
    for (const orderId of new Set(items.map((i) => i.orderId))) {
      const o = items.find((i) => i.orderId === orderId)!.order;
      const payload: OrderUpdatedPayload = { orderId, tableId: o.tableId };
      this.realtime.toRestaurant(SocketEvents.ORDER_UPDATED, payload);
    }
    return pending.length;
  }

  // ─────────────────────────── Auxiliares ───────────────────────────

  private async loadItems(ids: string[]): Promise<ItemWithOrder[]> {
    const unique = [...new Set(ids)];
    if (unique.length !== ids.length)
      throw new BadRequestException('La lista tiene platos repetidos.');
    const items = await this.tp.db.orderItem.findMany({
      where: { id: { in: unique } },
      include: ITEM_WITH_ORDER,
    });
    if (items.length !== unique.length) throw new NotFoundException('No se encontró algún plato.');
    return items;
  }

  /** Platos completos (principal + partes en otras estaciones) a partir de los ids principales. */
  private async loadGroups(
    mainIds: string[],
  ): Promise<{ main: ItemWithOrder; rows: ItemWithOrder[] }[]> {
    const ids = [...new Set(mainIds)];
    if (ids.length === 0) return [];
    const rows = await this.tp.db.orderItem.findMany({
      where: { OR: [{ id: { in: ids } }, { parentItemId: { in: ids } }] },
      include: ITEM_WITH_ORDER,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return ids.flatMap((id) => {
      const main = rows.find((r) => r.id === id);
      if (!main) return [];
      return [{ main, rows: [main, ...rows.filter((r) => r.parentItemId === id)] }];
    });
  }

  /**
   * Avisa a la estación, al restaurante y al mesero del pedido. Un plato que se prepara en
   * varias estaciones se avisa como listo solo cuando la ÚLTIMA estación lo termina.
   */
  private async notify(items: ItemWithOrder[], changes: KdsChange[]): Promise<void> {
    const byId = new Map(items.map((i) => [i.id, i]));

    for (const stationId of new Set(items.map((i) => i.stationId))) {
      this.realtime.toStation(stationId, SocketEvents.KDS_ITEMS_UPDATED, {
        changes: changes.filter((c) => byId.get(c.itemId)!.stationId === stationId),
      });
    }

    for (const orderId of new Set(items.map((i) => i.orderId))) {
      const orderItems = items.filter((i) => i.orderId === orderId);
      const order = orderItems[0]!.order;
      const updated: OrderUpdatedPayload = { orderId, tableId: order.tableId };
      this.realtime.toRestaurant(SocketEvents.ORDER_UPDATED, updated);

      const ids = new Set(orderItems.map((i) => i.id));
      const nowReady = changes.filter((c) => ids.has(c.itemId) && c.to === 'LISTO');
      const noLongerReady = changes.filter((c) => ids.has(c.itemId) && c.from === 'LISTO');

      if (nowReady.length > 0) {
        const roots = nowReady.map((c) => byId.get(c.itemId)!).map((i) => i.parentItemId ?? i.id);
        const complete = (await this.loadGroups(roots)).filter(
          (g) => combinedStatus(g.rows.map((r) => r.status)) === 'LISTO',
        );
        if (complete.length > 0) {
          const stations = [...new Set(complete.flatMap((g) => g.rows.map((r) => r.station.name)))];
          const payload: WaiterItemReadyPayload = {
            orderId,
            orderNumber: order.number,
            tableId: order.tableId,
            tableName: order.table.name,
            stationName: stations.join(' y '),
            items: complete.map(({ main }) => ({
              id: main.id,
              dishName: main.dishName,
              quantity: main.quantity,
            })),
          };
          this.realtime.toWaiter(order.waiterId, SocketEvents.WAITER_ITEM_READY, payload);
          // Mismo `tag` que el aviso local de ReadyNotifier: si llegan los dos, se ve uno solo.
          this.push.toUsers([order.waiterId], {
            title: `${payload.tableName}: listo para llevar`,
            body: payload.items.map((i) => `${i.quantity}× ${i.dishName}`).join(', '),
            url: `/mesero/mesa/${payload.tableId}`,
            tag: orderId,
          });
        }
      }
      if (noLongerReady.length > 0) {
        // El mesero conoce el plato por su id principal.
        const roots = noLongerReady
          .map((c) => byId.get(c.itemId)!)
          .map((i) => i.parentItemId ?? i.id);
        const payload: WaiterReadyUndonePayload = {
          orderId,
          itemIds: [...new Set(roots)],
        };
        this.realtime.toWaiter(order.waiterId, SocketEvents.WAITER_READY_UNDONE, payload);
      }
    }
  }
}

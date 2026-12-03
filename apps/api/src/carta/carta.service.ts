import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  type AuthUser,
  type CartaDto,
  type CartaRequestDto,
  type CartaRequestItem,
  customerStage,
  type DishOptionGroup,
  resolveOptions,
  MAX_CARTA_UNITS,
  MAX_PENDING_CARTA_ORDERS,
  normalizeGuestName,
  type QrMode,
  SocketEvents,
  type TableQrListDto,
  type TableRequestDto,
  type TableRequestKind,
  type TableRequestStatus,
  type TakeawayResponse,
} from '@dogui/shared';
import { type DiningTable, type Dish, type Prisma, type TableRequest } from '@prisma/client';
import { type Env } from '../config/env';
import { isUniqueViolation } from '../common/prisma-errors';
import { OrdersService, partClientId } from '../orders/orders.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { requireRestaurantId, runWithTenant } from '../tenancy/tenant-context';
import { TenantPrismaService } from '../tenancy/tenant-prisma.service';

/** Usuario ficticio para el contexto de las rutas públicas (el cliente no es un usuario). */
const CUSTOMER_USER_ID = '00000000-0000-4000-8000-000000000000';
/** El cliente ve sus pedidos de las últimas horas; el personal, las solicitudes del día. */
const CUSTOMER_WINDOW_MS = 8 * 3600_000;
const STAFF_WINDOW_MS = 12 * 3600_000;

const newToken = () => randomBytes(18).toString('base64url');

export interface CreateRequestInput {
  clientId: string;
  deviceKey: string;
  kind: TableRequestKind;
  items?: CartaRequestItem[];
  guestName?: string | null;
}

@Injectable()
export class CartaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tp: TenantPrismaService,
    private readonly orders: OrdersService,
    private readonly realtime: RealtimeService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  // ─────────────────────────── Cliente (rutas públicas) ───────────────────────────

  /**
   * Busca la mesa por el código del QR (sin usuario: consulta directa) y ejecuta `fn` con ese
   * restaurante en contexto, así el resto usa el acceso filtrado por restaurante de siempre.
   */
  private async withTable<T>(
    token: string,
    fn: (table: DiningTable, mode: QrMode) => Promise<T>,
  ): Promise<T> {
    const table =
      token.length <= 64
        ? await this.prisma.diningTable.findUnique({
            where: { qrToken: token },
            include: { restaurant: { select: { suspendedAt: true, qrMode: true } } },
          })
        : null;
    if (
      !table ||
      !table.active ||
      table.kind !== 'MESA' ||
      table.restaurant.suspendedAt ||
      table.restaurant.qrMode === 'APAGADA'
    ) {
      throw new NotFoundException('Esta carta no está disponible. Pide ayuda al personal.');
    }
    const { restaurant, ...plain } = table;
    return runWithTenant(
      {
        restaurantId: table.restaurantId,
        userId: CUSTOMER_USER_ID,
        role: 'MESERO',
        deviceId: null,
      },
      () => fn(plain, restaurant.qrMode as QrMode),
    );
  }

  carta(token: string): Promise<CartaDto> {
    return this.withTable(token, async (table, mode) => {
      const [r, categories] = await Promise.all([
        this.tp.db.restaurant.findFirstOrThrow(),
        this.tp.db.category.findMany({
          where: { active: true },
          orderBy: { sortOrder: 'asc' },
          include: {
            dishes: {
              where: { archivedAt: null, systemKind: null },
              orderBy: { sortOrder: 'asc' },
            },
          },
        }),
      ]);
      return {
        restaurantName: r.name,
        tableName: table.name,
        mode,
        allowNotes: r.cartaNotes,
        style: r.cartaStyle,
        color: r.cartaColor,
        logoUrl: r.logoUrl,
        pricesIncludeIva: r.pricesIncludeIva,
        serviceRateBp: r.serviceEnabled ? r.serviceRateBp : 0,
        game: r.cartaGame,
        categories: categories
          .filter((c) => c.dishes.length > 0)
          .map((c) => ({
            id: c.id,
            name: c.name,
            dishes: c.dishes.map((d) => ({
              id: d.id,
              name: d.name,
              description: d.description,
              ingredients: d.ingredients,
              priceCents: d.priceCents,
              photoUrl: d.photoUrl,
              available: d.available,
              quickNotes: d.quickNotes,
              optionGroups: groupsOf(d),
            })),
          })),
      };
    });
  }

  createRequest(token: string, input: CreateRequestInput): Promise<CartaRequestDto> {
    return this.withTable(token, async (table, mode) => {
      // Reintento del mismo celular: se devuelve lo ya creado.
      const again = await this.tp.db.tableRequest.findFirst({
        where: { clientId: input.clientId },
      });
      if (again) {
        if (again.tableId !== table.id) throw new ConflictException('Solicitud repetida.');
        return (await this.customerDtos([again]))[0]!;
      }

      let items: CartaRequestItem[] | null = null;
      if (input.kind === 'PEDIDO') {
        if (mode !== 'PEDIR') {
          throw new ForbiddenException('En este local se pide al mesero. Puedes llamarlo.');
        }
        items = await this.validItems(input.items ?? []);
        const pending = await this.tp.db.tableRequest.count({
          where: { tableId: table.id, kind: 'PEDIDO', status: 'PENDIENTE' },
        });
        if (pending >= MAX_PENDING_CARTA_ORDERS) {
          throw new ConflictException(
            'Ya hay pedidos esperando confirmación en esta mesa. Espera al mesero.',
          );
        }
      } else {
        // Llamar al mozo / pedir la cuenta: si ya hay un aviso igual sin atender, no se repite.
        const same = await this.tp.db.tableRequest.findFirst({
          where: { tableId: table.id, kind: input.kind, status: 'PENDIENTE' },
        });
        if (same) return (await this.customerDtos([same]))[0]!;
      }

      let created: TableRequest;
      try {
        created = await this.tp.db.tableRequest.create({
          data: {
            restaurantId: requireRestaurantId(),
            tableId: table.id,
            clientId: input.clientId,
            deviceKey: input.deviceKey,
            kind: input.kind,
            items: (items ?? undefined) as Prisma.InputJsonValue | undefined,
            guestName: normalizeGuestName(input.guestName),
          },
        });
      } catch (e) {
        if (isUniqueViolation(e)) throw new ConflictException('Solicitud repetida.');
        throw e;
      }
      this.realtime.toRestaurant(SocketEvents.TABLE_REQUESTS_CHANGED, {
        kind: created.kind,
        tableName: table.name,
      });
      return (await this.customerDtos([created]))[0]!;
    });
  }

  myRequests(token: string, deviceKey: string): Promise<CartaRequestDto[]> {
    return this.withTable(token, async (table) => {
      // Cuando caja cobra y cierra la mesa, lo anterior ya no se muestra: «Mis pedidos» vuelve
      // a empezar para los siguientes clientes (o para la siguiente visita).
      const lastClosed = await this.tp.db.order.findFirst({
        where: { tableId: table.id, status: 'CERRADO', closedAt: { not: null } },
        orderBy: { closedAt: 'desc' },
        select: { closedAt: true },
      });
      const since = new Date(
        Math.max(Date.now() - CUSTOMER_WINDOW_MS, lastClosed?.closedAt?.getTime() ?? 0),
      );
      const rows = await this.tp.db.tableRequest.findMany({
        where: {
          tableId: table.id,
          deviceKey,
          createdAt: { gt: since },
        },
        orderBy: { createdAt: 'desc' },
        take: 20,
      });
      return this.customerDtos(rows);
    });
  }

  /** Platos existentes, disponibles y con cantidades razonables (se agrupan las repetidas). */
  async validItems(raw: CartaRequestItem[]): Promise<CartaRequestItem[]> {
    if (raw.length === 0) throw new BadRequestException('Agrega al menos un plato.');
    const units = raw.reduce((s, i) => s + i.quantity, 0);
    if (units > MAX_CARTA_UNITS) {
      throw new BadRequestException(
        `Hasta ${MAX_CARTA_UNITS} platos por pedido. Para más, llama al mesero.`,
      );
    }
    const ids = [...new Set(raw.map((i) => i.dishId))];
    const [dishes, { cartaNotes }] = await Promise.all([
      this.tp.db.dish.findMany({ where: { id: { in: ids }, archivedAt: null, systemKind: null } }),
      this.tp.db.restaurant.findFirstOrThrow({ select: { cartaNotes: true } }),
    ]);
    const byId = new Map(dishes.map((d) => [d.id, d]));
    const missing = ids.filter((id) => !byId.has(id));
    if (missing.length) throw new BadRequestException('Algún plato ya no está en la carta.');
    const out = raw.filter((i) => !byId.get(i.dishId)!.available);
    if (out.length) {
      const names = [...new Set(out.map((i) => byId.get(i.dishId)!.name))].join(', ');
      throw new ConflictException(`Agotado: ${names}. Quítalo del pedido.`);
    }
    return raw.map((i) => {
      const d = byId.get(i.dishId)!;
      const opts = resolveOptions(d.name, groupsOf(d), i.optionIds);
      if (!opts.ok) throw new BadRequestException(opts.error);
      return {
        dishId: i.dishId,
        quantity: i.quantity,
        notes: cartaNotes ? i.notes?.trim() || null : onlyQuickNotes(i.notes, d.quickNotes),
        optionIds: opts.selected.map((o) => o.id),
      };
    });
  }

  private async customerDtos(rows: TableRequest[]): Promise<CartaRequestDto[]> {
    const dishIds = new Set<string>();
    for (const r of rows) for (const i of itemsOf(r)) dishIds.add(i.dishId);
    const roundIds = rows.map((r) => r.roundId).filter((x): x is string => !!x);
    const [dishes, roundItems] = await Promise.all([
      this.tp.db.dish.findMany({ where: { id: { in: [...dishIds] } } }),
      roundIds.length
        ? this.tp.db.orderItem.findMany({
            where: { roundId: { in: roundIds } },
            select: { roundId: true, status: true },
          })
        : [],
    ]);
    const dishById = new Map(dishes.map((d) => [d.id, d]));
    return rows.map((r) => {
      const priced = itemsOf(r).map((i) => ({
        i,
        ...priceOf(dishById.get(i.dishId), i.optionIds),
      }));
      const items = priced.map(({ i, label }) => ({
        dishName: dishById.get(i.dishId)?.name ?? 'Plato',
        quantity: i.quantity,
        notes: i.notes ?? null,
        options: label,
      }));
      const totalCents = priced.reduce((s, { i, unitCents }) => s + unitCents * i.quantity, 0);
      return {
        id: r.id,
        kind: r.kind as TableRequestKind,
        status: r.status as TableRequestStatus,
        stage:
          r.kind === 'PEDIDO'
            ? customerStage(
                r.status as TableRequestStatus,
                roundItems.filter((x) => x.roundId === r.roundId).map((x) => x.status),
              )
            : null,
        createdAt: r.createdAt.toISOString(),
        items,
        totalCents,
        rejectReason: r.rejectReason,
      };
    });
  }

  // ─────────────────────────── Personal ───────────────────────────

  async pending(): Promise<TableRequestDto[]> {
    const all = await this.tp.db.tableRequest.findMany({
      where: {
        status: 'PENDIENTE',
        createdAt: { gte: new Date(Date.now() - STAFF_WINDOW_MS) },
      },
      orderBy: { createdAt: 'asc' },
      include: { table: { select: { name: true } } },
    });
    // Un llamado o pedido de una mesa que ya se cobró y cerró después, ya no hace falta atenderlo.
    const tableIds = [...new Set(all.map((r) => r.tableId))];
    const closed = tableIds.length
      ? await this.tp.db.order.groupBy({
          by: ['tableId'],
          where: { tableId: { in: tableIds }, status: 'CERRADO', closedAt: { not: null } },
          _max: { closedAt: true },
        })
      : [];
    const closedAt = new Map(closed.map((c) => [c.tableId, c._max.closedAt?.getTime() ?? 0]));
    const rows = all.filter((r) => r.createdAt.getTime() > (closedAt.get(r.tableId) ?? 0));
    const dishIds = [...new Set(rows.flatMap((r) => itemsOf(r).map((i) => i.dishId)))];
    const dishes = await this.tp.db.dish.findMany({ where: { id: { in: dishIds } } });
    const byId = new Map(dishes.map((d) => [d.id, d]));
    return rows.map((r) => {
      const items = itemsOf(r).map((i) => {
        const d = byId.get(i.dishId);
        const { label, unitCents, ok } = priceOf(d, i.optionIds);
        return {
          dishId: i.dishId,
          dishName: d?.name ?? 'Plato eliminado',
          quantity: i.quantity,
          notes: i.notes ?? null,
          options: label,
          unitPriceCents: unitCents,
          // Si el plato o una opción elegida se agotó, el mesero lo ve tachado.
          available: !!d && d.available && !d.archivedAt && ok,
        };
      });
      return {
        id: r.id,
        kind: r.kind as TableRequestKind,
        status: r.status as TableRequestStatus,
        tableId: r.tableId,
        tableName: r.table.name,
        createdAt: r.createdAt.toISOString(),
        guestName: r.guestName,
        items,
        totalCents: items.reduce((s, i) => s + i.unitPriceCents * i.quantity, 0),
      };
    });
  }

  /**
   * El mesero confirma un pedido de la carta: se envía a cocina como una ronda más de la mesa
   * (o abre la mesa si estaba libre). La solicitud se "toma" primero, así dos meseros no lo
   * envían dos veces; si el envío falla (p. ej. un plato se agotó) vuelve a quedar pendiente.
   */
  async confirm(id: string, actor: AuthUser): Promise<void> {
    const req = await this.tp.db.tableRequest.findUnique({ where: { id } });
    if (!req) throw new NotFoundException('No se encontró la solicitud.');
    if (req.kind !== 'PEDIDO') throw new BadRequestException('Esta solicitud no es un pedido.');
    const claimed = await this.tp.db.tableRequest.updateMany({
      where: { id, status: 'PENDIENTE' },
      data: { status: 'CONFIRMADA', resolvedById: actor.id, resolvedAt: new Date() },
    });
    if (claimed.count !== 1) throw new ConflictException('Otra persona ya atendió este pedido.');

    const roundClientId = partClientId(req.id, 'ronda');
    const items = itemsOf(req).map((i, idx) => ({
      clientId: partClientId(req.id, `item-${idx}`),
      dishId: i.dishId,
      quantity: i.quantity,
      notes: i.notes ?? null,
      optionIds: i.optionIds ?? [],
    }));
    try {
      const open = await this.tp.db.order.findFirst({
        where: { tableId: req.tableId, status: { not: 'CERRADO' } },
      });
      const { order } = open
        ? await this.orders.addRound(open.id, { clientId: roundClientId, items }, actor)
        : await this.orders.create(
            {
              clientId: partClientId(req.id, 'pedido'),
              roundClientId,
              tableId: req.tableId,
              items,
              guestName: req.guestName,
            },
            actor,
          );
      const round = await this.tp.db.orderRound.findFirst({ where: { clientId: roundClientId } });
      await this.tp.db.tableRequest.update({
        where: { id },
        data: { orderId: order.id, roundId: round?.id ?? null },
      });
    } catch (e) {
      await this.tp.db.tableRequest.update({
        where: { id },
        data: { status: 'PENDIENTE', resolvedById: null, resolvedAt: null },
      });
      throw e;
    }
    this.realtime.toRestaurant(SocketEvents.TABLE_REQUESTS_CHANGED);
  }

  /** Rechazar un pedido o marcar como atendido un llamado / pedido de cuenta. */
  async resolve(id: string, reason: string | undefined, actor: AuthUser): Promise<void> {
    const req = await this.tp.db.tableRequest.findUnique({ where: { id } });
    if (!req) throw new NotFoundException('No se encontró la solicitud.');
    const { count } = await this.tp.db.tableRequest.updateMany({
      where: { id, status: 'PENDIENTE' },
      data: {
        status: req.kind === 'PEDIDO' ? 'RECHAZADA' : 'ATENDIDA',
        rejectReason: req.kind === 'PEDIDO' ? reason?.trim() || null : null,
        resolvedById: actor.id,
        resolvedAt: new Date(),
      },
    });
    if (count !== 1) throw new ConflictException('Otra persona ya atendió esta solicitud.');
    this.realtime.toRestaurant(SocketEvents.TABLE_REQUESTS_CHANGED);
  }

  // ─────────────────────────── Para llevar ───────────────────────────

  /**
   * Mesa interna para un pedido para llevar: reutiliza una libre ("Para llevar 1, 2…") o crea
   * otra. Así caja, cocina y comprobantes funcionan igual que con una mesa del salón.
   */
  async takeaway(): Promise<TakeawayResponse> {
    const restaurantId = requireRestaurantId();
    for (let attempt = 0; attempt < 3; attempt++) {
      const free = await this.tp.db.diningTable.findFirst({
        where: {
          kind: 'LLEVAR',
          active: true,
          orders: { none: { status: { not: 'CERRADO' } } },
        },
        orderBy: { sortOrder: 'asc' },
      });
      if (free) return { tableId: free.id, tableName: free.name };
      const n = (await this.tp.db.diningTable.count({ where: { kind: 'LLEVAR' } })) + 1;
      try {
        const t = await this.tp.db.diningTable.create({
          data: {
            restaurantId,
            name: `Para llevar ${n}`,
            capacity: 1,
            kind: 'LLEVAR',
            sortOrder: 1000 + n,
          },
        });
        return { tableId: t.id, tableName: t.name };
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
      }
    }
    throw new ConflictException('No se pudo preparar el pedido para llevar. Intenta de nuevo.');
  }

  // ─────────────────────────── QR de las mesas ───────────────────────────

  async qrList(): Promise<TableQrListDto> {
    const tables = await this.tp.db.diningTable.findMany({
      where: { kind: 'MESA', active: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    const missing = tables.filter((t) => !t.qrToken);
    for (const t of missing) t.qrToken = newToken();
    if (missing.length) {
      await this.tp.db.$transaction(
        missing.map((t) =>
          this.tp.db.diningTable.update({ where: { id: t.id }, data: { qrToken: t.qrToken } }),
        ),
      );
    }
    const base = this.publicUrl();
    return {
      publicUrl: base,
      tables: tables.map((t) => ({
        tableId: t.id,
        tableName: t.name,
        token: t.qrToken!,
        url: base ? `${base}/m/${t.qrToken}` : null,
      })),
    };
  }

  /** Nuevo código para una mesa: el QR anterior deja de funcionar (si se filtró una foto). */
  async regenerateQr(tableId: string): Promise<void> {
    const t = await this.tp.db.diningTable.findUnique({ where: { id: tableId } });
    if (!t || t.kind !== 'MESA') throw new NotFoundException('No se encontró la mesa.');
    await this.tp.db.diningTable.update({ where: { id: tableId }, data: { qrToken: newToken() } });
  }

  private publicUrl(): string | null {
    const url = this.config.get('PUBLIC_URL', { infer: true });
    return url ? url.replace(/\/+$/, '') : null;
  }
}

/**
 * Con las indicaciones libres apagadas, de lo que manda el cliente solo quedan las notas rápidas
 * que el dueño configuró para ese plato (la carta las manda unidas por comas).
 */
export function onlyQuickNotes(notes: string | null | undefined, quick: string[]): string | null {
  if (!notes) return null;
  const allowed = new Map(quick.map((q) => [q.trim().toLowerCase(), q.trim()]));
  const kept = notes
    .split(',')
    .map((p) => allowed.get(p.trim().toLowerCase()))
    .filter((p): p is string => !!p);
  return kept.length ? [...new Set(kept)].join(', ') : null;
}

export function groupsOf(d: Dish): DishOptionGroup[] {
  return (d.optionGroups as unknown as DishOptionGroup[] | null) ?? [];
}

/** Precio por unidad con extras y texto de las opciones (para mostrar una solicitud). */
export function priceOf(
  d: Dish | undefined,
  optionIds: string[] | undefined,
): { label: string | null; unitCents: number; ok: boolean } {
  if (!d) return { label: null, unitCents: 0, ok: false };
  const r = resolveOptions(d.name, groupsOf(d), optionIds);
  return r.ok
    ? { label: r.label, unitCents: d.priceCents + r.extraCents, ok: true }
    : { label: null, unitCents: d.priceCents, ok: false };
}

function itemsOf(r: TableRequest): CartaRequestItem[] {
  return Array.isArray(r.items) ? (r.items as unknown as CartaRequestItem[]) : [];
}

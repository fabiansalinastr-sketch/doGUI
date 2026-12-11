import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type AuthUser,
  type BillLine,
  calculateBill,
  type CartaGameDto,
  type CartaRequestItem,
  type CreateWebOrderRequest,
  deliveryFee,
  deliveryMissingCents,
  effectiveServiceRateBp,
  firstName,
  formatCents,
  MAX_PENDING_WEB_ORDERS,
  nextWebOrderStatus,
  type PublicMenuDto,
  type PublicWebOrderDto,
  SocketEvents,
  type StoreDelivery,
  type StorePayment,
  type WebOrderDto,
  type WebOrderLineDto,
  type WebOrdersSummaryDto,
  type WebOrderStatus,
  webOrderStage,
  whatsappNumber,
} from '@dogui/shared';
import { type Dish, type Prisma, type Restaurant, type WebOrder } from '@prisma/client';
import { groupsOf, priceOf, CartaService } from '../carta/carta.service';
import { isUniqueViolation } from '../common/prisma-errors';
import { assertOpen, etaOf, hoursOf, pauseOf, statusOf } from '../tienda-online/online-status';
import { destinationInput, destinationOf, liveLocationFor } from '../delivery/live-location';
import { KdsService } from '../kds/kds.service';
import { type CreateOrderDto } from '../orders/orders.dto';
import { OrdersService, partClientId } from '../orders/orders.service';
import { PrismaService } from '../prisma/prisma.service';
import { saveOrderProof, type UploadedPhoto } from '../media/media.controller';
import { RealtimeService } from '../realtime/realtime.service';
import { PushService } from '../push/push.module';
import { requireRestaurantId, runWithTenant } from '../tenancy/tenant-context';
import { TenantPrismaService } from '../tenancy/tenant-prisma.service';

/** Usuario ficticio para el contexto de las rutas públicas (el cliente no es un usuario). */
const CUSTOMER_USER_ID = '00000000-0000-4000-8000-000000000000';
const OPEN: WebOrderStatus[] = ['NUEVO', 'ACEPTADO', 'ENVIADO'];

const INCLUDE = {
  order: {
    select: {
      number: true,
      status: true,
      table: { select: { name: true } },
      items: { select: { status: true } },
    },
  },
  driver: { select: { name: true } },
} satisfies Prisma.WebOrderInclude;
type Row = Prisma.WebOrderGetPayload<{ include: typeof INCLUDE }>;

/** La cocina terminó: todos los platos vigentes están listos o entregados. */
function kitchenReady(row: Row): boolean {
  const live = (row.order?.items ?? []).filter((i) => i.status !== 'CANCELADO');
  return live.length > 0 && live.every((i) => i.status === 'LISTO' || i.status === 'ENTREGADO');
}

function itemsOf(w: WebOrder): CartaRequestItem[] {
  return Array.isArray(w.items) ? (w.items as unknown as CartaRequestItem[]) : [];
}

@Injectable()
export class WebOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tp: TenantPrismaService,
    private readonly realtime: RealtimeService,
    private readonly push: PushService,
    private readonly carta: CartaService,
    private readonly orders: OrdersService,
    private readonly kds: KdsService,
  ) {}

  // ─────────────────────────── Cliente (rutas públicas) ───────────────────────────

  private async withRestaurant<T>(slug: string, fn: (r: Restaurant) => Promise<T>): Promise<T> {
    const r =
      slug.length <= 80 ? await this.prisma.restaurant.findUnique({ where: { slug } }) : null;
    if (!r || r.businessType !== 'RESTAURANTE' || !r.tiendaOnline || r.suspendedAt) {
      throw new NotFoundException('Este restaurante no recibe pedidos online por ahora.');
    }
    return runWithTenant(
      { restaurantId: r.id, userId: CUSTOMER_USER_ID, role: 'MESERO', deviceId: null },
      () => fn(r),
    );
  }

  menu(slug: string): Promise<PublicMenuDto> {
    return this.withRestaurant(slug, async (r) => {
      const [categories, zones] = await Promise.all([
        this.tp.db.category.findMany({
          where: { active: true, systemKind: null },
          orderBy: { sortOrder: 'asc' },
          include: {
            dishes: {
              where: { archivedAt: null, systemKind: null },
              orderBy: { sortOrder: 'asc' },
            },
          },
        }),
        r.tiendaEnvio ? this.activeZones() : Promise.resolve([]),
      ]);
      return {
        slug: r.slug,
        restaurantName: r.name,
        address: r.address,
        whatsapp: whatsappNumber(r.tiendaWhatsapp),
        allowNotes: r.cartaNotes,
        style: r.cartaStyle,
        color: r.cartaColor,
        logoUrl: r.logoUrl,
        pricesIncludeIva: r.pricesIncludeIva,
        // Los pedidos online son para llevar o a domicilio.
        serviceRateBp: effectiveServiceRateBp(r, true),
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
        retiro: r.tiendaRetiro,
        envio: r.tiendaEnvio,
        envioCents: r.tiendaEnvio ? r.tiendaEnvioCents : 0,
        zones: zones.map((z) => ({ id: z.id, name: z.name, feeCents: z.feeCents })),
        envioMinCents: r.deliveryMinCents,
        envioGratisDesdeCents: r.deliveryFreeFromCents,
        pagoInfo: r.tiendaPagoInfo,
        status: statusOf(r),
        hours: hoursOf(r),
        eta: etaOf(r),
      };
    });
  }

  create(slug: string, dto: CreateWebOrderRequest): Promise<PublicWebOrderDto> {
    return this.withRestaurant(slug, async (r) => {
      const again = await this.tp.db.webOrder.findFirst({ where: { clientId: dto.clientId } });
      if (again) return this.publicDto(again.trackingToken);

      assertOpen(r);
      if (dto.delivery === 'RETIRO' && !r.tiendaRetiro) {
        throw new BadRequestException('Este restaurante no tiene retiro en el local. Elige envío.');
      }
      if (dto.delivery === 'ENVIO' && !r.tiendaEnvio) {
        throw new BadRequestException('Este restaurante no hace envíos. Elige retiro en el local.');
      }
      if (dto.delivery === 'ENVIO' && !dto.address?.trim()) {
        throw new BadRequestException('Escribe la dirección para el envío.');
      }
      const phone = dto.phone.replace(/[\s-]/g, '');
      const pending = await this.tp.db.webOrder.count({ where: { phone, status: 'NUEVO' } });
      if (pending >= MAX_PENDING_WEB_ORDERS) {
        throw new ConflictException(
          'Ya tienes pedidos esperando confirmación. Espera a que el restaurante los revise.',
        );
      }

      // Platos existentes, disponibles, con opciones válidas (igual que la carta de la mesa).
      const items = await this.carta.validItems(dto.items);
      const dishes = await this.dishMap(items);
      const lines: BillLine[] = items.map((i) => {
        const d = dishes.get(i.dishId)!;
        return {
          unitPriceCents: priceOf(d, i.optionIds).unitCents,
          quantity: i.quantity,
          ivaRateBp: d.ivaRateBp,
        };
      });
      const subtotal = lines.reduce((s, l) => s + l.unitPriceCents * l.quantity, 0);

      let shipping = 0;
      let zoneName: string | null = null;
      if (dto.delivery === 'ENVIO') {
        const missing = deliveryMissingCents(subtotal, r.deliveryMinCents);
        if (missing > 0) {
          throw new BadRequestException(
            `El envío es para pedidos desde ${formatCents(r.deliveryMinCents)}. Te faltan ${formatCents(missing)}.`,
          );
        }
        const zones = await this.activeZones();
        let base = r.tiendaEnvioCents;
        if (zones.length > 0) {
          const zone = zones.find((z) => z.id === dto.zoneId);
          if (!zone) throw new BadRequestException('Elige tu zona para el envío.');
          base = zone.feeCents;
          zoneName = zone.name;
        }
        shipping = deliveryFee(subtotal, base, r.deliveryFreeFromCents);
      }
      // Lo mismo que cobrará caja: platos y envío, con IVA y servicio según el restaurante.
      const total = calculateBill(
        shipping > 0 ? [...lines, { unitPriceCents: shipping, quantity: 1 }] : lines,
        {
          ivaRateBp: r.ivaRateBp,
          pricesIncludeIva: r.pricesIncludeIva,
          serviceEnabled: effectiveServiceRateBp(r, true) > 0,
          serviceRateBp: effectiveServiceRateBp(r, true),
        },
      ).totalCents;

      const restaurantId = requireRestaurantId();
      const trackingToken = randomBytes(16).toString('base64url');
      try {
        await this.tp.db.$transaction(async (tx) => {
          const seq = await tx.restaurant.update({
            where: { id: restaurantId },
            data: { storeOrderSeq: { increment: 1 } },
            select: { storeOrderSeq: true },
          });
          await tx.webOrder.create({
            data: {
              restaurantId,
              clientId: dto.clientId,
              number: seq.storeOrderSeq,
              trackingToken,
              delivery: dto.delivery,
              payment: dto.payment,
              customerName: dto.customerName.trim(),
              phone,
              address: dto.delivery === 'ENVIO' ? dto.address!.trim() : null,
              reference: dto.delivery === 'ENVIO' ? dto.reference?.trim() || null : null,
              ...destinationInput(dto.delivery, dto.lat, dto.lng),
              zoneName,
              notes: dto.notes?.trim() || null,
              items: items as unknown as Prisma.InputJsonValue,
              subtotalCents: subtotal,
              shippingCents: shipping,
              totalCents: total,
            },
          });
        });
      } catch (e) {
        if (isUniqueViolation(e)) {
          const done = await this.tp.db.webOrder.findFirst({ where: { clientId: dto.clientId } });
          if (done) return this.publicDto(done.trackingToken);
        }
        throw e;
      }
      this.realtime.toRestaurant(SocketEvents.WEB_ORDERS_CHANGED, { kind: 'nuevo' });
      this.push.toRoles(['DUENO', 'CAJERO'], {
        title: 'Nuevo pedido online',
        body: `${dto.customerName.trim()} · ${dto.delivery === 'ENVIO' ? 'a domicilio' : 'para retirar'} · ${formatCents(total)}`,
        url: '/pedidos-web',
        tag: 'pedido-web',
      });
      return this.publicDto(trackingToken);
    });
  }

  async tracking(token: string): Promise<PublicWebOrderDto> {
    if (token.length > 64) throw new NotFoundException('No encontramos ese pedido.');
    const o = await this.prisma.webOrder.findUnique({
      where: { trackingToken: token },
      select: { restaurantId: true },
    });
    if (!o) throw new NotFoundException('No encontramos ese pedido.');
    return runWithTenant(
      { restaurantId: o.restaurantId, userId: CUSTOMER_USER_ID, role: 'MESERO', deviceId: null },
      () => this.publicDto(token),
    );
  }

  /**
   * El cliente sube (o cambia) la foto del comprobante de su transferencia desde el enlace
   * privado del pedido. Solo mientras el pedido sigue abierto y sin cobrar.
   */
  async attachProof(token: string, file: UploadedPhoto | undefined): Promise<PublicWebOrderDto> {
    if (token.length > 64) throw new NotFoundException('No encontramos ese pedido.');
    const found = await this.prisma.webOrder.findUnique({
      where: { trackingToken: token },
      select: { restaurantId: true },
    });
    if (!found) throw new NotFoundException('No encontramos ese pedido.');
    return runWithTenant(
      {
        restaurantId: found.restaurantId,
        userId: CUSTOMER_USER_ID,
        role: 'MESERO',
        deviceId: null,
      },
      async () => {
        const w = await this.tp.db.webOrder.findFirstOrThrow({
          where: { trackingToken: token },
          include: { order: { select: { status: true } } },
        });
        if (w.payment !== 'TRANSFERENCIA') {
          throw new BadRequestException('Este pedido no se paga por transferencia.');
        }
        if (w.order?.status === 'CERRADO' || w.status === 'ENTREGADO' || w.status === 'CANCELADO') {
          throw new ConflictException('Este pedido ya está cerrado: no hace falta el comprobante.');
        }
        const proofMediaId = await saveOrderProof(
          this.tp.db,
          found.restaurantId,
          file,
          w.proofMediaId,
        );
        await this.tp.db.webOrder.update({
          where: { id: w.id },
          data: { proofMediaId, proofAt: new Date() },
        });
        this.changed();
        return this.publicDto(token);
      },
    );
  }

  private async publicDto(token: string): Promise<PublicWebOrderDto> {
    const o = await this.tp.db.webOrder.findFirst({
      where: { trackingToken: token },
      include: INCLUDE,
    });
    if (!o) throw new NotFoundException('No encontramos ese pedido.');
    const r = await this.tp.db.restaurant.findFirstOrThrow();
    const [lines] = await this.linesOf([o]);
    return {
      number: o.number,
      trackingToken: o.trackingToken,
      stage: webOrderStage(o.status as WebOrderStatus, kitchenReady(o)),
      delivery: o.delivery as StoreDelivery,
      payment: o.payment as StorePayment,
      customerName: o.customerName,
      items: lines!,
      subtotalCents: o.subtotalCents,
      shippingCents: o.shippingCents,
      totalCents: o.totalCents,
      paid: o.order?.status === 'CERRADO',
      proofAt: o.proofAt?.toISOString() ?? null,
      cancelReason: o.cancelReason,
      zoneName: o.zoneName,
      driverName: o.driver ? firstName(o.driver.name) : null,
      destination: destinationOf(o),
      driverLocation: await liveLocationFor(this.tp.db, o.status, o.driverId),
      createdAt: o.createdAt.toISOString(),
      restaurant: {
        name: r.name,
        slug: r.slug,
        whatsapp: whatsappNumber(r.tiendaWhatsapp),
        address: r.address,
        pagoInfo: r.tiendaPagoInfo,
      },
      game: r.cartaGame ? await this.gameOf(r) : null,
    };
  }

  /** Juego de la espera: fotos de los platos disponibles, con el estilo de la carta. */
  private async gameOf(r: {
    cartaStyle: string;
    cartaColor: string | null;
    logoUrl: string | null;
  }): Promise<CartaGameDto> {
    const dishes = await this.tp.db.dish.findMany({
      where: { archivedAt: null, systemKind: null, available: true, photoUrl: { not: null } },
      orderBy: { sortOrder: 'asc' },
      select: { photoUrl: true },
      take: 24,
    });
    return {
      photos: dishes.map((d) => d.photoUrl!),
      style: r.cartaStyle,
      color: r.cartaColor,
      logoUrl: r.logoUrl,
    };
  }

  // ─────────────────────────── Personal ───────────────────────────

  async summary(): Promise<WebOrdersSummaryDto> {
    const [r, nuevos, abiertos] = await Promise.all([
      this.tp.db.restaurant.findFirstOrThrow(),
      this.tp.db.webOrder.count({ where: { status: 'NUEVO' } }),
      this.tp.db.webOrder.count({ where: { status: { in: OPEN } } }),
    ]);
    return { enabled: r.tiendaOnline, nuevos, abiertos, pause: pauseOf(r) };
  }

  async list(open: boolean): Promise<WebOrderDto[]> {
    const rows = await this.tp.db.webOrder.findMany({
      // Abiertos: en curso, y los entregados cuya cuenta aún no se cobra en caja.
      where: open
        ? {
            OR: [
              { status: { in: OPEN } },
              { status: 'ENTREGADO', order: { status: { not: 'CERRADO' } } },
            ],
          }
        : {},
      orderBy: { createdAt: open ? 'asc' : 'desc' },
      take: open ? 200 : 100,
      include: INCLUDE,
    });
    return this.toDtos(rows);
  }

  /**
   * Acepta el pedido: se crea un pedido «Para llevar» y va a cocina como cualquier otro. Se
   * «toma» primero (dos personas no lo aceptan dos veces); si falla, vuelve a quedar nuevo.
   */
  async accept(id: string, actor: AuthUser): Promise<WebOrderDto> {
    const w = await this.find(id);
    if (w.status !== 'NUEVO') throw new ConflictException('Este pedido ya fue atendido.');
    const claimed = await this.tp.db.webOrder.updateMany({
      where: { id, status: 'NUEVO' },
      data: { status: 'ACEPTADO', handledById: actor.id },
    });
    if (claimed.count !== 1) throw new ConflictException('Otra persona ya atendió este pedido.');
    try {
      const { tableId } = await this.carta.takeaway();
      const roundClientId = partClientId(w.id, 'ronda');
      const dto = {
        clientId: partClientId(w.id, 'pedido'),
        roundClientId,
        tableId,
        guestName: `${w.delivery === 'ENVIO' ? 'Domicilio' : 'Retiro'} #${w.number} · ${w.customerName}`,
        items: itemsOf(w).map((i, idx) => ({
          clientId: partClientId(w.id, `item-${idx}`),
          dishId: i.dishId,
          quantity: i.quantity,
          notes: i.notes ?? null,
          optionIds: i.optionIds ?? [],
        })),
      } as CreateOrderDto;
      const { order } = await this.orders.create(dto, actor);
      if (w.shippingCents > 0) await this.addShippingLine(w, order.id, roundClientId, actor);
      await this.tp.db.webOrder.update({ where: { id }, data: { orderId: order.id } });
    } catch (e) {
      await this.tp.db.webOrder.update({
        where: { id },
        data: { status: 'NUEVO', handledById: null },
      });
      throw e;
    }
    this.changed();
    return this.dto(id);
  }

  /**
   * Siguiente paso después de aceptar: enviado (sale el repartidor) o entregado. `expect` evita
   * saltarse un paso con una pantalla desactualizada; `collected` = el repartidor cobró.
   */
  async advance(
    id: string,
    actor: AuthUser,
    opts: { expect?: WebOrderStatus; collected?: boolean } = {},
  ): Promise<WebOrderDto> {
    const w = await this.find(id);
    const next = nextWebOrderStatus(w.status as WebOrderStatus, w.delivery as StoreDelivery);
    if (!next) throw new ConflictException('Este pedido ya está cerrado.');
    if (next === 'ACEPTADO') return this.accept(id, actor);
    if (opts.expect && next !== opts.expect) {
      throw new ConflictException('El pedido cambió. Actualiza la pantalla.');
    }
    const now = new Date();
    const { count } = await this.tp.db.webOrder.updateMany({
      where: { id, status: w.status },
      data: {
        status: next,
        handledById: actor.id,
        ...(next === 'ENVIADO' ? { departedAt: now } : {}),
        ...(next === 'ENTREGADO' ? { deliveredAt: now } : {}),
        ...(opts.collected ? { collectedAt: now } : {}),
      },
    });
    if (count !== 1) throw new ConflictException('Otra persona ya cambió este pedido.');
    // Los platos listos salen del local: dejan de figurar «por entregar» para los meseros.
    if (w.orderId) await this.handOver(w.orderId, actor);
    this.changed();
    return this.dto(id);
  }

  /** Cancela: antes de aceptar basta el motivo; después se cancelan sus platos y se libera. */
  async cancel(id: string, reason: string, actor: AuthUser): Promise<WebOrderDto> {
    const w = await this.find(id);
    if (w.status === 'ENTREGADO' || w.status === 'CANCELADO') {
      throw new ConflictException('Este pedido ya está cerrado.');
    }
    if (w.orderId) {
      const order = await this.tp.db.order.findUniqueOrThrow({
        where: { id: w.orderId },
        include: { items: { where: { parentItemId: null, status: { not: 'CANCELADO' } } } },
      });
      if (order.status === 'CERRADO') {
        throw new ConflictException(
          'Este pedido ya se cobró en caja: anúlalo allí con una nota de crédito.',
        );
      }
      const started = order.items.some((i) => i.status !== 'PENDIENTE');
      if (started && !['DUENO', 'CAJERO', 'SUPERVISOR'].includes(actor.role)) {
        throw new ForbiddenException(
          'La cocina ya empezó: solo el dueño, el supervisor o el cajero pueden cancelarlo.',
        );
      }
      for (const i of order.items) await this.orders.cancelItem(i.id, reason, actor);
      await this.orders.closeEmpty(order.id);
    }
    const { count } = await this.tp.db.webOrder.updateMany({
      where: { id, status: w.status },
      data: { status: 'CANCELADO', cancelReason: reason.trim(), handledById: actor.id },
    });
    if (count !== 1) throw new ConflictException('Otra persona ya cambió este pedido.');
    this.changed();
    return this.dto(id);
  }

  async assignDriver(id: string, driverId: string | null, actor: AuthUser): Promise<WebOrderDto> {
    const w = await this.find(id);
    if (w.delivery !== 'ENVIO') throw new BadRequestException('Este pedido se retira en el local.');
    if (w.status === 'ENTREGADO' || w.status === 'CANCELADO') {
      throw new ConflictException('Este pedido ya está cerrado.');
    }
    // Sin repartidor, quien atiende puede llevarlo él mismo («Lo llevo yo»).
    if (driverId && driverId !== actor.id) {
      const d = await this.tp.db.user.findFirst({
        where: { id: driverId, role: 'REPARTIDOR', active: true, deletedAt: null },
      });
      if (!d) throw new BadRequestException('Ese repartidor no existe o está desactivado.');
    }
    await this.tp.db.webOrder.update({ where: { id }, data: { driverId } });
    this.changed();
    return this.dto(id);
  }

  // ─────────────────────────── Para el repartidor ───────────────────────────

  /** Entregas abiertas con envío (del repartidor, o todas las asignadas si es el dueño). */
  async driverRows(actor: AuthUser): Promise<{ row: Row; lines: WebOrderLineDto[] }[]> {
    const rows = await this.tp.db.webOrder.findMany({
      where: {
        delivery: 'ENVIO',
        status: { in: ['ACEPTADO', 'ENVIADO'] },
        ...(actor.role === 'DUENO' ? { driverId: { not: null } } : { driverId: actor.id }),
      },
      orderBy: { createdAt: 'asc' },
      take: 100,
      include: INCLUDE,
    });
    const lines = await this.linesOf(rows);
    return rows.map((row, k) => ({ row, lines: lines[k]! }));
  }

  /** El pedido tal como lo ve el repartidor (para validar antes de salir o entregar). */
  async driverJob(id: string, actor: AuthUser, status: WebOrderStatus) {
    const w = await this.tp.db.webOrder.findUnique({ where: { id }, include: INCLUDE });
    if (!w || w.delivery !== 'ENVIO') throw new NotFoundException('No se encontró la entrega.');
    if (actor.role !== 'DUENO' && w.driverId !== actor.id) {
      throw new ForbiddenException('Esta entrega es de otro repartidor.');
    }
    if (w.status !== status)
      throw new ConflictException('El pedido cambió. Actualiza la pantalla.');
    return { ...w, paid: w.order?.status === 'CERRADO' };
  }

  readonly kitchenReady = kitchenReady;

  // ─────────────────────────── Auxiliares ───────────────────────────

  private changed(): void {
    this.realtime.toRestaurant(SocketEvents.WEB_ORDERS_CHANGED);
  }

  private activeZones() {
    return this.tp.db.deliveryZone.findMany({
      where: { active: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  private async find(id: string): Promise<WebOrder> {
    const w = await this.tp.db.webOrder.findUnique({ where: { id } });
    if (!w) throw new NotFoundException('No se encontró el pedido.');
    return w;
  }

  private async dto(id: string): Promise<WebOrderDto> {
    const row = await this.tp.db.webOrder.findUniqueOrThrow({ where: { id }, include: INCLUDE });
    return (await this.toDtos([row]))[0]!;
  }

  private async dishMap(items: CartaRequestItem[]): Promise<Map<string, Dish>> {
    const ids = [...new Set(items.map((i) => i.dishId))];
    const dishes = ids.length ? await this.tp.db.dish.findMany({ where: { id: { in: ids } } }) : [];
    return new Map(dishes.map((d) => [d.id, d]));
  }

  /** Detalle de platos (nombre, opciones y precio) de varios pedidos con una sola consulta. */
  private async linesOf(rows: WebOrder[]): Promise<WebOrderLineDto[][]> {
    const dishes = await this.dishMap(rows.flatMap(itemsOf));
    return rows.map((w) =>
      itemsOf(w).map((i) => {
        const d = dishes.get(i.dishId);
        const { label, unitCents } = priceOf(d, i.optionIds);
        return {
          dishName: d?.name ?? 'Plato',
          quantity: i.quantity,
          options: label,
          notes: i.notes ?? null,
          unitPriceCents: unitCents,
        };
      }),
    );
  }

  private async toDtos(rows: Row[]): Promise<WebOrderDto[]> {
    const lines = await this.linesOf(rows);
    return rows.map((o, k) => ({
      id: o.id,
      number: o.number,
      status: o.status as WebOrderStatus,
      stage: webOrderStage(o.status as WebOrderStatus, kitchenReady(o)),
      delivery: o.delivery as StoreDelivery,
      payment: o.payment as StorePayment,
      customerName: o.customerName,
      phone: o.phone,
      address: o.address,
      reference: o.reference,
      zoneName: o.zoneName,
      notes: o.notes,
      items: lines[k]!,
      subtotalCents: o.subtotalCents,
      shippingCents: o.shippingCents,
      totalCents: o.totalCents,
      orderNumber: o.order?.number ?? null,
      tableName: o.order?.table.name ?? null,
      paid: o.order?.status === 'CERRADO',
      collected: !!o.collectedAt,
      proofMediaId: o.proofMediaId,
      proofAt: o.proofAt?.toISOString() ?? null,
      driverId: o.driverId,
      driverName: o.driver?.name ?? null,
      cancelReason: o.cancelReason,
      createdAt: o.createdAt.toISOString(),
      departedAt: o.departedAt?.toISOString() ?? null,
      deliveredAt: o.deliveredAt?.toISOString() ?? null,
    }));
  }

  /** Los platos listos de este pedido pasan a «entregados» (salieron del local). */
  private async handOver(orderId: string, actor: AuthUser): Promise<void> {
    const ready = await this.tp.db.orderItem.findMany({
      where: { orderId, parentItemId: null, status: 'LISTO' },
      select: { id: true },
    });
    if (ready.length === 0) return;
    try {
      await this.kds.deliver(
        ready.map((i) => i.id),
        actor,
      );
    } catch {
      // Algún plato tiene una parte aún en preparación: se entregará desde el salón.
    }
  }

  /**
   * El costo del envío va en la cuenta como una línea más («Envío a domicilio · Norte»), así
   * entra al cierre de caja, al comprobante y a los reportes. Usa un plato interno que no se ve
   * en el menú; la línea nace entregada para que no aparezca en cocina.
   */
  private async addShippingLine(
    w: WebOrder,
    orderId: string,
    roundClientId: string,
    actor: AuthUser,
  ): Promise<void> {
    const clientId = partClientId(w.id, 'envio');
    if (await this.tp.db.orderItem.findFirst({ where: { clientId } })) return;
    const dish = await this.shippingDish();
    const round = await this.tp.db.orderRound.findFirstOrThrow({
      where: { clientId: roundClientId },
    });
    const now = new Date();
    await this.tp.db.orderItem.create({
      data: {
        restaurantId: requireRestaurantId(),
        orderId,
        roundId: round.id,
        clientId,
        dishId: dish.id,
        stationId: dish.stationId,
        dishName: w.zoneName ? `Envío a domicilio · ${w.zoneName}` : 'Envío a domicilio',
        unitPriceCents: w.shippingCents,
        ivaRateBp: null,
        quantity: 1,
        status: 'ENTREGADO',
        createdById: actor.id,
        readyAt: now,
        readyById: actor.id,
        deliveredAt: now,
        deliveredById: actor.id,
      },
    });
  }

  private async shippingDish(): Promise<Dish> {
    const found = await this.tp.db.dish.findFirst({ where: { systemKind: 'ENVIO' } });
    if (found) return found;
    const restaurantId = requireRestaurantId();
    const station = await this.tp.db.station.findFirst({ orderBy: { sortOrder: 'asc' } });
    if (!station) throw new ConflictException('Crea al menos una estación de cocina.');
    const category =
      (await this.tp.db.category.findFirst({ where: { systemKind: 'ENVIO' } })) ??
      (await this.tp.db.category.create({
        data: {
          restaurantId,
          name: 'Envíos a domicilio (automático)',
          active: false,
          systemKind: 'ENVIO',
          sortOrder: 9999,
        },
      }));
    return this.tp.db.dish.create({
      data: {
        restaurantId,
        categoryId: category.id,
        stationId: station.id,
        name: 'Envío a domicilio',
        priceCents: 0,
        systemKind: 'ENVIO',
      },
    });
  }
}

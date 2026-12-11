import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type AuthUser,
  calculateBill,
  type CreateStoreOrderRequest,
  type OnlineOrdersSummaryDto,
  type OnlinePauseDto,
  PAUSE_INDEFINITE_MIN,
  validWeekHours,
  deliveryFee,
  deliveryMissingCents,
  firstName,
  formatCents,
  MAX_PENDING_STORE_ORDERS,
  MAX_STORE_ORDER_UNITS,
  nextStoreOrderStatus,
  type PublicProductDto,
  type PublicStoreDto,
  type PublicStoreOrderDto,
  SocketEvents,
  type StoreDelivery,
  type StoreOnlineSettingsDto,
  type StoreOrderDto,
  type StoreOrderStatus,
  type StorePayment,
  variantLabel,
  whatsappNumber,
} from '@dogui/shared';
import { Prisma, type Restaurant } from '@prisma/client';
import { isUniqueViolation } from '../common/prisma-errors';
import { assertOpen, etaOf, hoursOf, pauseOf, statusOf } from './online-status';
import { destinationInput, destinationOf, liveLocationFor } from '../delivery/live-location';
import { saveOrderProof, type UploadedPhoto } from '../media/media.controller';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { PushService } from '../push/push.module';
import { moveStock } from '../sales/sales.service';
import { requireRestaurantId, runWithTenant } from '../tenancy/tenant-context';
import { TenantPrismaService } from '../tenancy/tenant-prisma.service';

/** Usuario ficticio para el contexto de las rutas públicas (el cliente no es un usuario). */
const CUSTOMER_USER_ID = '00000000-0000-4000-8000-000000000000';

const ORDER_INCLUDE = {
  items: {
    include: {
      variant: { select: { stock: true, product: { select: { ivaRateBp: true } } } },
    },
  },
  sale: { select: { id: true, number: true } },
  handledBy: { select: { name: true } },
  driver: { select: { name: true } },
} satisfies Prisma.StoreOrderInclude;
type OrderRow = Prisma.StoreOrderGetPayload<{ include: typeof ORDER_INCLUDE }>;

@Injectable()
export class TiendaOnlineService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tp: TenantPrismaService,
    private readonly realtime: RealtimeService,
    private readonly push: PushService,
  ) {}

  // ─────────────────────────── Cliente (rutas públicas) ───────────────────────────

  /** Busca la tienda por su identificador y ejecuta `fn` con ese negocio en contexto. */
  private async withStore<T>(slug: string, fn: (r: Restaurant) => Promise<T>): Promise<T> {
    const r =
      slug.length <= 80 ? await this.prisma.restaurant.findUnique({ where: { slug } }) : null;
    if (!r || r.businessType !== 'TIENDA' || !r.tiendaOnline || r.suspendedAt) {
      throw new NotFoundException('Esta tienda no está disponible.');
    }
    return runWithTenant(
      { restaurantId: r.id, userId: CUSTOMER_USER_ID, role: 'MESERO', deviceId: null },
      () => fn(r),
    );
  }

  catalog(slug: string): Promise<PublicStoreDto> {
    return this.withStore(slug, async (r) => {
      const products = await this.tp.db.product.findMany({
        where: { archivedAt: null, online: true },
        orderBy: { name: 'asc' },
        include: { variants: { where: { active: true } }, category: true },
      });
      const shown: PublicProductDto[] = products
        .filter((p) => p.variants.length > 0)
        .map((p) => {
          const prices = p.variants.map((v) => v.priceCents ?? p.priceCents);
          return {
            id: p.id,
            name: p.name,
            brand: p.brand,
            description: p.description,
            // Sin foto principal, la primera de las demás hace de portada.
            photoUrl: p.photoUrl ?? p.extraPhotos[0] ?? null,
            extraPhotos: p.photoUrl ? p.extraPhotos : p.extraPhotos.slice(1),
            categoryId: p.categoryId,
            priceCents: p.priceCents,
            minPriceCents: Math.min(...prices),
            maxPriceCents: Math.max(...prices),
            sizes: p.sizes,
            colors: p.colors,
            // El cliente no ve cuántas hay: solo si hay y si quedan pocas.
            variants: p.variants.map((v) => ({
              id: v.id,
              size: v.size,
              color: v.color,
              priceCents: v.priceCents ?? p.priceCents,
              available: v.stock > 0,
              few: v.stock > 0 && v.stock <= 2,
            })),
          };
        });
      const catIds = new Set(shown.map((p) => p.categoryId).filter(Boolean));
      const categories = products
        .map((p) => p.category)
        .filter(
          (c, i, all): c is NonNullable<typeof c> =>
            !!c && catIds.has(c.id) && all.findIndex((x) => x?.id === c.id) === i,
        )
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
        .map((c) => ({ id: c.id, name: c.name }));
      const zones = r.tiendaEnvio ? await this.activeZones() : [];
      return {
        slug: r.slug,
        name: r.name,
        logoUrl: r.logoUrl,
        style: r.cartaStyle,
        color: r.cartaColor,
        address: r.address,
        phone: r.phone,
        whatsapp: whatsappNumber(r.tiendaWhatsapp),
        retiro: r.tiendaRetiro,
        envio: r.tiendaEnvio,
        envioCents: r.tiendaEnvio ? r.tiendaEnvioCents : 0,
        zones: zones.map((z) => ({ id: z.id, name: z.name, feeCents: z.feeCents })),
        envioMinCents: r.deliveryMinCents,
        envioGratisDesdeCents: r.deliveryFreeFromCents,
        status: statusOf(r),
        hours: hoursOf(r),
        eta: etaOf(r),
        pagoInfo: r.tiendaPagoInfo,
        apartar: r.tiendaApartar,
        apartarDias: r.tiendaApartarDias,
        categories,
        products: shown,
      };
    });
  }

  createOrder(slug: string, dto: CreateStoreOrderRequest): Promise<PublicStoreOrderDto> {
    return this.withStore(slug, async (r) => {
      // Reintento del mismo celular: se devuelve el pedido ya creado.
      const again = await this.tp.db.storeOrder.findFirst({ where: { clientId: dto.clientId } });
      if (again) return this.publicDto(again.trackingToken);

      assertOpen(r);
      if (dto.delivery === 'RETIRO' && !r.tiendaRetiro) {
        throw new BadRequestException('Esta tienda no tiene retiro en el local. Elige envío.');
      }
      if (dto.delivery === 'ENVIO' && !r.tiendaEnvio) {
        throw new BadRequestException('Esta tienda no hace envíos. Elige retiro en el local.');
      }
      if (dto.delivery === 'ENVIO' && !dto.address?.trim()) {
        throw new BadRequestException('Escribe la dirección para el envío.');
      }
      const phone = dto.phone.replace(/[\s-]/g, '');
      const pending = await this.tp.db.storeOrder.count({ where: { phone, status: 'NUEVO' } });
      if (pending >= MAX_PENDING_STORE_ORDERS) {
        throw new ConflictException(
          'Ya tienes pedidos esperando confirmación. Espera a que la tienda los revise.',
        );
      }

      const qty = new Map<string, number>();
      for (const i of dto.items) qty.set(i.variantId, (qty.get(i.variantId) ?? 0) + i.quantity);
      const units = [...qty.values()].reduce((s, n) => s + n, 0);
      if (units > MAX_STORE_ORDER_UNITS) {
        throw new BadRequestException(`Hasta ${MAX_STORE_ORDER_UNITS} prendas por pedido.`);
      }
      const variants = await this.tp.db.productVariant.findMany({
        where: {
          id: { in: [...qty.keys()] },
          active: true,
          product: { archivedAt: null, online: true },
        },
        include: { product: true },
      });
      if (variants.length !== qty.size) {
        throw new BadRequestException('Alguna prenda ya no está disponible. Actualiza la página.');
      }
      for (const v of variants) {
        if (v.stock < qty.get(v.id)!) {
          throw new ConflictException(
            v.stock > 0
              ? `De ${v.product.name} ${variantLabel(v)} solo quedan ${v.stock}.`
              : `${v.product.name} ${variantLabel(v)} se agotó. Quítalo del pedido.`,
          );
        }
      }
      const lines = variants.map((v) => ({
        v,
        quantity: qty.get(v.id)!,
        unitPriceCents: v.priceCents ?? v.product.priceCents,
      }));
      const subtotal = lines.reduce((s, l) => s + l.unitPriceCents * l.quantity, 0);
      let shipping = 0;
      let zoneName: string | null = null;
      if (dto.delivery === 'ENVIO') {
        const missing = deliveryMissingCents(subtotal, r.deliveryMinCents);
        if (missing > 0) {
          throw new BadRequestException(
            `El envío es para compras desde ${formatCents(r.deliveryMinCents)}. Te faltan ${formatCents(missing)}.`,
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
      const restaurantId = requireRestaurantId();
      const trackingToken = randomBytes(16).toString('base64url');

      try {
        await this.tp.db.$transaction(async (tx) => {
          const seq = await tx.restaurant.update({
            where: { id: restaurantId },
            data: { storeOrderSeq: { increment: 1 } },
            select: { storeOrderSeq: true },
          });
          const order = await tx.storeOrder.create({
            data: {
              restaurantId,
              clientId: dto.clientId,
              number: seq.storeOrderSeq,
              trackingToken,
              delivery: dto.delivery,
              payment: dto.payment,
              customerName: dto.customerName.trim(),
              phone,
              email: dto.email?.trim().toLowerCase() || null,
              address: dto.delivery === 'ENVIO' ? dto.address!.trim() : null,
              reference: dto.delivery === 'ENVIO' ? dto.reference?.trim() || null : null,
              ...destinationInput(dto.delivery, dto.lat, dto.lng),
              zoneName,
              notes: dto.notes?.trim() || null,
              subtotalCents: subtotal,
              shippingCents: shipping,
              totalCents: subtotal + shipping,
            },
          });
          await tx.storeOrderItem.createMany({
            data: lines.map((l) => ({
              restaurantId,
              orderId: order.id,
              variantId: l.v.id,
              productName: l.v.product.name,
              variantLabel: variantLabel(l.v),
              quantity: l.quantity,
              unitPriceCents: l.unitPriceCents,
            })),
          });
        });
      } catch (e) {
        if (isUniqueViolation(e)) {
          const done = await this.tp.db.storeOrder.findFirst({ where: { clientId: dto.clientId } });
          if (done) return this.publicDto(done.trackingToken);
        }
        throw e;
      }
      this.realtime.toRestaurant(SocketEvents.STORE_ORDERS_CHANGED, { kind: 'nuevo' });
      this.push.toRoles(['DUENO', 'CAJERO'], {
        title: 'Nuevo pedido en la tienda online',
        body: `${dto.customerName.trim()} · ${dto.delivery === 'ENVIO' ? 'a domicilio' : 'para retirar'} · ${formatCents(subtotal + shipping)}`,
        url: '/tienda/pedidos',
        tag: 'pedido-tienda',
      });
      return this.publicDto(trackingToken);
    });
  }

  /** Seguimiento del pedido por su enlace privado (no hace falta cuenta). */
  async tracking(token: string): Promise<PublicStoreOrderDto> {
    if (token.length > 64) throw new NotFoundException('No encontramos ese pedido.');
    const o = await this.prisma.storeOrder.findUnique({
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
   * privado del pedido. Solo mientras el pedido sigue abierto y sin pagar.
   */
  async attachProof(token: string, file: UploadedPhoto | undefined): Promise<PublicStoreOrderDto> {
    if (token.length > 64) throw new NotFoundException('No encontramos ese pedido.');
    const found = await this.prisma.storeOrder.findUnique({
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
        const o = await this.tp.db.storeOrder.findFirstOrThrow({ where: { trackingToken: token } });
        if (o.payment !== 'TRANSFERENCIA') {
          throw new BadRequestException('Este pedido no se paga por transferencia.');
        }
        if (o.paidAt || o.status === 'ENTREGADO' || o.status === 'CANCELADO') {
          throw new ConflictException('Este pedido ya está cerrado: no hace falta el comprobante.');
        }
        const proofMediaId = await saveOrderProof(
          this.tp.db,
          found.restaurantId,
          file,
          o.proofMediaId,
        );
        await this.tp.db.storeOrder.update({
          where: { id: o.id },
          data: { proofMediaId, proofAt: new Date() },
        });
        this.realtime.toRestaurant(SocketEvents.STORE_ORDERS_CHANGED, { kind: 'comprobante' });
        return this.publicDto(token);
      },
    );
  }

  private async publicDto(token: string): Promise<PublicStoreOrderDto> {
    const o = await this.tp.db.storeOrder.findFirst({
      where: { trackingToken: token },
      include: { items: true, driver: { select: { name: true } } },
    });
    if (!o) throw new NotFoundException('No encontramos ese pedido.');
    const r = await this.tp.db.restaurant.findFirstOrThrow();
    return {
      number: o.number,
      trackingToken: o.trackingToken,
      status: o.status as StoreOrderStatus,
      delivery: o.delivery as StoreDelivery,
      payment: o.payment as StorePayment,
      customerName: o.customerName,
      items: o.items.map((i) => ({
        productName: i.productName,
        variantLabel: i.variantLabel,
        quantity: i.quantity,
        unitPriceCents: i.unitPriceCents,
      })),
      subtotalCents: o.subtotalCents,
      shippingCents: o.shippingCents,
      totalCents: o.totalCents,
      paid: !!o.paidAt,
      proofAt: o.proofAt?.toISOString() ?? null,
      cancelReason: o.cancelReason,
      zoneName: o.zoneName,
      driverName: o.driver ? firstName(o.driver.name) : null,
      destination: destinationOf(o),
      driverLocation: await liveLocationFor(this.tp.db, o.status, o.driverId),
      createdAt: o.createdAt.toISOString(),
      store: {
        name: r.name,
        slug: r.slug,
        style: r.cartaStyle,
        color: r.cartaColor,
        whatsapp: whatsappNumber(r.tiendaWhatsapp),
        address: r.address,
        pagoInfo: r.tiendaPagoInfo,
      },
    };
  }

  // ─────────────────────────── Tienda (personal) ───────────────────────────

  async list(open: boolean): Promise<StoreOrderDto[]> {
    const rows = await this.tp.db.storeOrder.findMany({
      // Abiertos: en curso, y los entregados que aún no se cobran en caja.
      where: open
        ? {
            OR: [
              { status: { in: ['NUEVO', 'CONFIRMADO', 'LISTO', 'ENVIADO'] } },
              { status: 'ENTREGADO', paidAt: null },
            ],
          }
        : {},
      orderBy: { createdAt: open ? 'asc' : 'desc' },
      take: open ? 200 : 100,
      include: ORDER_INCLUDE,
    });
    const r = await this.tp.db.restaurant.findFirstOrThrow();
    return rows.map((o) => toDto(o, r));
  }

  /**
   * Avanza al siguiente paso. Al confirmar se descuenta el stock (si alcanza). `expect` evita
   * saltarse un paso si la pantalla estaba desactualizada; `collected` = el repartidor cobró al
   * entregar (el repartidor cobró).
   */
  async advance(
    id: string,
    actor: AuthUser,
    opts: { expect?: StoreOrderStatus; collected?: boolean } = {},
  ): Promise<StoreOrderDto> {
    const o = await this.find(id);
    const next = nextStoreOrderStatus(o.status as StoreOrderStatus, o.delivery as StoreDelivery);
    if (!next) throw new ConflictException('Este pedido ya está cerrado.');
    if (opts.expect && next !== opts.expect) {
      throw new ConflictException('El pedido cambió. Actualiza la pantalla.');
    }
    const collectedOnDelivery = !!opts.collected;
    await this.tp.db.$transaction(async (tx) => {
      const { count } = await tx.storeOrder.updateMany({
        where: { id, status: o.status },
        data: {
          status: next,
          handledById: actor.id,
          ...(next === 'CONFIRMADO' ? { stockTaken: true } : {}),
          ...(next === 'ENVIADO' ? { departedAt: new Date() } : {}),
          ...(next === 'ENTREGADO' ? { deliveredAt: new Date() } : {}),
          ...(next === 'ENTREGADO' && collectedOnDelivery ? { collectedAt: new Date() } : {}),
        },
      });
      if (count !== 1) throw new ConflictException('Otra persona ya cambió este pedido.');
      if (next === 'CONFIRMADO') {
        for (const i of o.items) {
          try {
            await moveStock(
              tx,
              i.variantId,
              -i.quantity,
              'VENTA',
              `Pedido web #${o.number}`,
              actor,
            );
          } catch {
            throw new ConflictException(
              `No alcanza el stock de ${i.productName} ${i.variantLabel}. Ajusta el stock o cancela el pedido.`,
            );
          }
        }
      }
    });
    this.realtime.toRestaurant(SocketEvents.STORE_ORDERS_CHANGED);
    return this.dto(await this.find(id));
  }

  /** Cancela: si el stock ya se había descontado, vuelve a la tienda. */
  async cancel(id: string, reason: string, actor: AuthUser): Promise<StoreOrderDto> {
    const o = await this.find(id);
    if (o.status === 'ENTREGADO' || o.status === 'CANCELADO') {
      throw new ConflictException('Este pedido ya está cerrado.');
    }
    if (o.sale) {
      throw new ConflictException(
        `Este pedido ya se cobró (venta ${o.sale.number}): anula la venta en Ventas.`,
      );
    }
    await this.tp.db.$transaction(async (tx) => {
      const { count } = await tx.storeOrder.updateMany({
        where: { id, status: o.status },
        data: {
          status: 'CANCELADO',
          cancelReason: reason.trim(),
          handledById: actor.id,
          stockTaken: false,
        },
      });
      if (count !== 1) throw new ConflictException('Otra persona ya cambió este pedido.');
      if (o.stockTaken) {
        for (const i of o.items) {
          await moveStock(
            tx,
            i.variantId,
            i.quantity,
            'DEVOLUCION',
            `Pedido web #${o.number} cancelado`,
            actor,
          );
        }
      }
    });
    this.realtime.toRestaurant(SocketEvents.STORE_ORDERS_CHANGED);
    return this.dto(await this.find(id));
  }

  async setPaid(id: string, paid: boolean): Promise<StoreOrderDto> {
    await this.find(id);
    await this.tp.db.storeOrder.update({
      where: { id },
      data: { paidAt: paid ? new Date() : null },
    });
    this.realtime.toRestaurant(SocketEvents.STORE_ORDERS_CHANGED);
    return this.dto(await this.find(id));
  }

  async settings(): Promise<StoreOnlineSettingsDto> {
    const r = await this.tp.db.restaurant.findFirstOrThrow();
    return toSettings(r);
  }

  /** Pausa los pedidos online (minutos; null = hasta que la reanuden) o la quita. */
  async pause(minutes: number | null | 'REANUDAR'): Promise<OnlinePauseDto> {
    const until =
      minutes === 'REANUDAR'
        ? null
        : new Date(Date.now() + (minutes ?? PAUSE_INDEFINITE_MIN) * 60_000);
    const r = await this.tp.db.restaurant.update({
      where: { id: requireRestaurantId() },
      data: { onlinePausedUntil: until },
    });
    this.realtime.toRestaurant(SocketEvents.STORE_ORDERS_CHANGED);
    this.realtime.toRestaurant(SocketEvents.WEB_ORDERS_CHANGED);
    return pauseOf(r);
  }

  /** Para el personal de la tienda: abierta, pedidos nuevos y en curso, pausa. */
  async summary(): Promise<OnlineOrdersSummaryDto> {
    const [r, nuevos, abiertos, apartados] = await Promise.all([
      this.tp.db.restaurant.findFirstOrThrow(),
      this.tp.db.storeOrder.count({ where: { status: 'NUEVO' } }),
      this.tp.db.storeOrder.count({
        where: { status: { in: ['NUEVO', 'CONFIRMADO', 'LISTO', 'ENVIADO'] } },
      }),
      this.tp.db.layawayRequest.count({ where: { status: 'NUEVO' } }),
    ]);
    return { enabled: r.tiendaOnline, nuevos, abiertos, pause: pauseOf(r), apartados };
  }

  async updateSettings(
    dto: Partial<Omit<StoreOnlineSettingsDto, 'slug' | 'pause'>>,
  ): Promise<StoreOnlineSettingsDto> {
    if (dto.whatsapp && !whatsappNumber(dto.whatsapp)) {
      throw new BadRequestException(
        'El WhatsApp debe ser un celular de Ecuador (ej.: 0991234567).',
      );
    }
    const current = await this.tp.db.restaurant.findFirstOrThrow();
    if (dto.hours !== undefined && dto.hours !== null && !validWeekHours(dto.hours)) {
      throw new BadRequestException('El horario no es válido: revisa las horas de cada día.');
    }
    const etaMin = dto.etaMin === undefined ? current.onlineEtaMin : dto.etaMin;
    const etaMax = dto.etaMax === undefined ? current.onlineEtaMax : dto.etaMax;
    if (etaMin && etaMax && etaMin > etaMax) {
      throw new BadRequestException('El tiempo «desde» no puede ser mayor que el «hasta».');
    }
    if (!(dto.retiro ?? current.tiendaRetiro) && !(dto.envio ?? current.tiendaEnvio)) {
      throw new BadRequestException('Deja al menos una forma de entrega: retiro o envío.');
    }
    const r = await this.tp.db.restaurant.update({
      where: { id: requireRestaurantId() },
      data: {
        tiendaOnline: dto.online,
        tiendaRetiro: dto.retiro,
        tiendaEnvio: dto.envio,
        tiendaEnvioCents: dto.envioCents,
        deliveryMinCents: dto.envioMinCents,
        deliveryFreeFromCents: dto.envioGratisDesdeCents,
        onlineHours:
          dto.hours === undefined
            ? undefined
            : dto.hours === null
              ? Prisma.DbNull
              : (dto.hours as unknown as Prisma.InputJsonValue),
        onlineEtaMin: dto.etaMin,
        onlineEtaMax: dto.etaMax,
        tiendaWhatsapp: dto.whatsapp === undefined ? undefined : dto.whatsapp?.trim() || null,
        tiendaPagoInfo: dto.pagoInfo === undefined ? undefined : dto.pagoInfo?.trim() || null,
        tiendaApartar: dto.apartar,
        tiendaApartarDias: dto.apartarDias,
      },
    });
    return toSettings(r);
  }

  /** Asigna (o quita) el repartidor de un pedido con envío que sigue abierto. */
  async assignDriver(id: string, driverId: string | null, actor: AuthUser): Promise<StoreOrderDto> {
    const o = await this.find(id);
    if (o.delivery !== 'ENVIO')
      throw new BadRequestException('Este pedido se retira en la tienda.');
    if (o.status === 'ENTREGADO' || o.status === 'CANCELADO') {
      throw new ConflictException('Este pedido ya está cerrado.');
    }
    // Sin repartidor, quien atiende puede llevarlo él mismo («Lo llevo yo»).
    if (driverId && driverId !== actor.id) {
      const d = await this.tp.db.user.findFirst({
        where: { id: driverId, role: 'REPARTIDOR', active: true, deletedAt: null },
      });
      if (!d) throw new BadRequestException('Ese repartidor no existe o está desactivado.');
    }
    await this.tp.db.storeOrder.update({ where: { id }, data: { driverId } });
    this.realtime.toRestaurant(SocketEvents.STORE_ORDERS_CHANGED);
    return this.dto(await this.find(id));
  }

  private activeZones() {
    return this.tp.db.deliveryZone.findMany({
      where: { active: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  private async dto(o: OrderRow): Promise<StoreOrderDto> {
    return toDto(o, await this.tp.db.restaurant.findFirstOrThrow());
  }

  private async find(id: string): Promise<OrderRow> {
    const o = await this.tp.db.storeOrder.findUnique({ where: { id }, include: ORDER_INCLUDE });
    if (!o) throw new NotFoundException('No se encontró el pedido.');
    return o;
  }
}

function toSettings(r: Restaurant): StoreOnlineSettingsDto {
  return {
    slug: r.slug,
    online: r.tiendaOnline,
    retiro: r.tiendaRetiro,
    envio: r.tiendaEnvio,
    envioCents: r.tiendaEnvioCents,
    envioMinCents: r.deliveryMinCents,
    envioGratisDesdeCents: r.deliveryFreeFromCents,
    hours: hoursOf(r),
    etaMin: r.onlineEtaMin,
    etaMax: r.onlineEtaMax,
    pause: pauseOf(r),
    whatsapp: r.tiendaWhatsapp,
    pagoInfo: r.tiendaPagoInfo,
    apartar: r.tiendaApartar,
    apartarDias: r.tiendaApartarDias,
  };
}

/** Lo que cobrará caja: prendas y envío con el IVA del negocio (igual que la venta). */
function chargeTotal(o: OrderRow, r: Restaurant): number {
  const lines = o.items.map((i) => ({
    unitPriceCents: i.unitPriceCents,
    quantity: i.quantity,
    ivaRateBp: i.variant.product.ivaRateBp ?? r.ivaRateBp,
  }));
  if (o.shippingCents > 0)
    lines.push({ unitPriceCents: o.shippingCents, quantity: 1, ivaRateBp: r.ivaRateBp });
  return calculateBill(lines, {
    ivaRateBp: r.ivaRateBp,
    pricesIncludeIva: r.pricesIncludeIva,
    serviceEnabled: false,
    serviceRateBp: 0,
  }).totalCents;
}

function toDto(o: OrderRow, r: Restaurant): StoreOrderDto {
  return {
    id: o.id,
    number: o.number,
    status: o.status as StoreOrderStatus,
    delivery: o.delivery as StoreDelivery,
    payment: o.payment as StorePayment,
    customerName: o.customerName,
    phone: o.phone,
    email: o.email,
    address: o.address,
    notes: o.notes,
    items: o.items.map((i) => ({
      variantId: i.variantId,
      productName: i.productName,
      variantLabel: i.variantLabel,
      quantity: i.quantity,
      unitPriceCents: i.unitPriceCents,
      stock: i.variant.stock,
    })),
    subtotalCents: o.subtotalCents,
    shippingCents: o.shippingCents,
    totalCents: o.totalCents,
    paid: !!o.paidAt,
    collected: !!o.collectedAt,
    proofMediaId: o.proofMediaId,
    proofAt: o.proofAt?.toISOString() ?? null,
    saleId: o.sale?.id ?? null,
    saleNumber: o.sale?.number ?? null,
    chargeTotalCents: chargeTotal(o, r),
    cancelReason: o.cancelReason,
    handledByName: o.handledBy?.name ?? null,
    zoneName: o.zoneName,
    reference: o.reference,
    driverId: o.driverId,
    driverName: o.driver?.name ?? null,
    departedAt: o.departedAt?.toISOString() ?? null,
    deliveredAt: o.deliveredAt?.toISOString() ?? null,
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
  };
}

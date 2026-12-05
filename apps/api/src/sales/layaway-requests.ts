import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  type AuthUser,
  calculateBill,
  type CreateStoreLayawayRequest,
  type LayawayRequestDto,
  type LayawayRequestStatus,
  localDateKey,
  MAX_PENDING_LAYAWAY_REQUESTS,
  MAX_STORE_ORDER_UNITS,
  type PublicLayawayStatus,
  type PublicStoreLayawayDto,
  SocketEvents,
  variantLabel,
  whatsappNumber,
} from '@dogui/shared';
import { type Prisma, type Restaurant } from '@prisma/client';
import { Throttle } from '@nestjs/throttler';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  Equals,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { CurrentUser, Public, Roles } from '../auth/decorators';
import { trim } from '../common/dto';
import { isUniqueViolation } from '../common/prisma-errors';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { assertOpen } from '../tienda-online/online-status';
import { requireRestaurantId, runWithTenant } from '../tenancy/tenant-context';
import { TenantPrismaService } from '../tenancy/tenant-prisma.service';
import { LayawaysService } from './layaways.service';

/** Usuario ficticio para el contexto de las rutas públicas (el cliente no es un usuario). */
const CUSTOMER_USER_ID = '00000000-0000-4000-8000-000000000000';
const UUID = new ParseUUIDPipe({ version: '4' });

/** Copia de cada prenda al momento de apartar (nombre y precio de ese día). */
interface RequestItem {
  variantId: string;
  productName: string;
  variantLabel: string;
  quantity: number;
  unitPriceCents: number;
}

const PUBLIC_INCLUDE = {
  layaway: { include: { items: true } },
} satisfies Prisma.LayawayRequestInclude;
type PublicRow = Prisma.LayawayRequestGetPayload<{ include: typeof PUBLIC_INCLUDE }>;

/**
 * Apartar desde la tienda online: el cliente elige las prendas y deja su nombre y celular; la
 * solicitud aparece al instante en «Apartados → Por confirmar». Al confirmarla se crea el
 * apartado normal (las prendas salen del stock, sin abono: paga al retirar). Así nadie bloquea el
 * inventario desde internet sin que la tienda lo revise.
 */
@Injectable()
export class LayawayRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tp: TenantPrismaService,
    private readonly realtime: RealtimeService,
    private readonly layaways: LayawaysService,
  ) {}

  // ─────────────────────────── Cliente (rutas públicas) ───────────────────────────

  create(slug: string, dto: CreateStoreLayawayRequest): Promise<PublicStoreLayawayDto> {
    return this.withStore(slug, async (r) => {
      const again = await this.tp.db.layawayRequest.findFirst({
        where: { clientId: dto.clientId },
      });
      if (again) return this.publicDto(again.trackingToken);

      if (!r.tiendaApartar) {
        throw new BadRequestException('Esta tienda no recibe apartados por internet.');
      }
      assertOpen(r);
      const phone = dto.phone.replace(/[\s-]/g, '');
      const pending = await this.tp.db.layawayRequest.count({ where: { phone, status: 'NUEVO' } });
      if (pending >= MAX_PENDING_LAYAWAY_REQUESTS) {
        throw new ConflictException(
          'Ya tienes apartados esperando confirmación. Espera a que la tienda los revise.',
        );
      }

      const qty = new Map<string, number>();
      for (const i of dto.items) qty.set(i.variantId, (qty.get(i.variantId) ?? 0) + i.quantity);
      const units = [...qty.values()].reduce((s, n) => s + n, 0);
      if (units > MAX_STORE_ORDER_UNITS) {
        throw new BadRequestException(`Hasta ${MAX_STORE_ORDER_UNITS} prendas por apartado.`);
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
              : `${v.product.name} ${variantLabel(v)} se agotó. Quítalo del apartado.`,
          );
        }
      }
      const items: RequestItem[] = variants.map((v) => ({
        variantId: v.id,
        productName: v.product.name,
        variantLabel: variantLabel(v),
        quantity: qty.get(v.id)!,
        unitPriceCents: v.priceCents ?? v.product.priceCents,
      }));
      // El mismo total que tendrá el apartado (con el IVA si la tienda lo suma aparte).
      const totalCents = calculateBill(
        variants.map((v) => ({
          unitPriceCents: v.priceCents ?? v.product.priceCents,
          quantity: qty.get(v.id)!,
          ivaRateBp: v.product.ivaRateBp ?? r.ivaRateBp,
        })),
        {
          ivaRateBp: r.ivaRateBp,
          pricesIncludeIva: r.pricesIncludeIva,
          serviceEnabled: false,
          serviceRateBp: 0,
        },
      ).totalCents;
      const trackingToken = randomBytes(16).toString('base64url');
      try {
        await this.tp.db.layawayRequest.create({
          data: {
            restaurantId: requireRestaurantId(),
            clientId: dto.clientId,
            trackingToken,
            customerName: dto.customerName.trim(),
            phone,
            notes: dto.notes?.trim() || null,
            items: items as unknown as Prisma.InputJsonValue,
            totalCents,
          },
        });
      } catch (e) {
        if (isUniqueViolation(e)) {
          const done = await this.tp.db.layawayRequest.findFirst({
            where: { clientId: dto.clientId },
          });
          if (done) return this.publicDto(done.trackingToken);
        }
        throw e;
      }
      this.realtime.toRestaurant(SocketEvents.LAYAWAYS_CHANGED, { kind: 'nuevo' });
      return this.publicDto(trackingToken);
    });
  }

  /** El cliente ve su apartado por su enlace privado (no hace falta cuenta). */
  async tracking(token: string): Promise<PublicStoreLayawayDto> {
    if (token.length > 64) throw new NotFoundException('No encontramos ese apartado.');
    const found = await this.prisma.layawayRequest.findUnique({
      where: { trackingToken: token },
      select: { restaurantId: true },
    });
    if (!found) throw new NotFoundException('No encontramos ese apartado.');
    return runWithTenant(
      {
        restaurantId: found.restaurantId,
        userId: CUSTOMER_USER_ID,
        role: 'MESERO',
        deviceId: null,
      },
      () => this.publicDto(token),
    );
  }

  // ─────────────────────────── Tienda (personal) ───────────────────────────

  /** Los que esperan confirmación, del más antiguo al más nuevo. */
  async pending(): Promise<LayawayRequestDto[]> {
    const rows = await this.tp.db.layawayRequest.findMany({
      where: { status: 'NUEVO' },
      orderBy: { createdAt: 'asc' },
      take: 100,
    });
    const ids = rows.flatMap((x) => itemsOf(x.items).map((i) => i.variantId));
    const stock = new Map(
      (
        await this.tp.db.productVariant.findMany({
          where: { id: { in: [...new Set(ids)] } },
          select: { id: true, stock: true },
        })
      ).map((v) => [v.id, v.stock]),
    );
    return rows.map((x) => ({
      id: x.id,
      status: x.status as LayawayRequestStatus,
      customerName: x.customerName,
      phone: x.phone,
      notes: x.notes,
      items: itemsOf(x.items).map((i) => ({ ...i, stock: stock.get(i.variantId) ?? 0 })),
      totalCents: x.totalCents,
      createdAt: x.createdAt.toISOString(),
    }));
  }

  /**
   * Confirmar: se crea el apartado (sin abono) con quien confirma; las prendas salen del stock y
   * se guardan los días que eligió la tienda.
   */
  async confirm(id: string, actor: AuthUser): Promise<{ layawayId: string }> {
    const req = await this.find(id);
    if (req.status === 'CONFIRMADO' && req.layawayId) return { layawayId: req.layawayId };
    if (req.status !== 'NUEVO') throw new ConflictException('Esta solicitud ya fue rechazada.');
    const r = await this.tp.db.restaurant.findFirstOrThrow();
    const due = localDateKey(new Date(Date.now() + r.tiendaApartarDias * 86_400_000), r.timezone);
    const items = itemsOf(req.items);
    const note = ['Apartado desde la tienda online', req.notes].filter(Boolean).join(' · ');
    const layaway = await this.layaways.create(
      {
        // El id de la solicitud: confirmar dos veces no crea dos apartados.
        clientId: req.id,
        customerName: req.customerName,
        phone: req.phone,
        dueDate: due,
        notes: note.slice(0, 300),
        items: items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
        payments: [],
      },
      actor,
    );
    await this.tp.db.layawayRequest.updateMany({
      where: { id, status: 'NUEVO' },
      data: { status: 'CONFIRMADO', layawayId: layaway.id, handledById: actor.id },
    });
    this.realtime.toRestaurant(SocketEvents.LAYAWAYS_CHANGED);
    return { layawayId: layaway.id };
  }

  async reject(id: string, reason: string, actor: AuthUser): Promise<void> {
    const req = await this.find(id);
    if (req.status !== 'NUEVO') throw new ConflictException('Esta solicitud ya fue atendida.');
    const { count } = await this.tp.db.layawayRequest.updateMany({
      where: { id, status: 'NUEVO' },
      data: { status: 'RECHAZADO', rejectReason: reason.trim(), handledById: actor.id },
    });
    if (count !== 1) throw new ConflictException('Otra persona ya atendió esta solicitud.');
    this.realtime.toRestaurant(SocketEvents.LAYAWAYS_CHANGED);
  }

  // ─────────────────────────── Ayudas ───────────────────────────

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

  private async find(id: string) {
    const req = await this.tp.db.layawayRequest.findUnique({ where: { id } });
    if (!req) throw new NotFoundException('No se encontró la solicitud.');
    return req;
  }

  private async publicDto(token: string): Promise<PublicStoreLayawayDto> {
    const x: PublicRow | null = await this.tp.db.layawayRequest.findFirst({
      where: { trackingToken: token },
      include: PUBLIC_INCLUDE,
    });
    if (!x) throw new NotFoundException('No encontramos ese apartado.');
    const r = await this.tp.db.restaurant.findFirstOrThrow();
    const l = x.layaway;
    const status: PublicLayawayStatus = l
      ? l.status === 'COMPLETADO'
        ? 'RETIRADO'
        : l.status === 'CANCELADO'
          ? 'CANCELADO'
          : 'APARTADO'
      : x.status === 'RECHAZADO'
        ? 'RECHAZADO'
        : 'RECIBIDO';
    return {
      trackingToken: x.trackingToken,
      status,
      number: l?.number ?? null,
      customerName: x.customerName,
      items: l
        ? l.items.map((i) => ({
            productName: i.productName,
            variantLabel: i.variantLabel,
            quantity: i.quantity,
            unitPriceCents: i.unitPriceCents,
          }))
        : itemsOf(x.items).map(({ variantId: _, ...i }) => i),
      totalCents: l?.totalCents ?? x.totalCents,
      paidCents: l?.paidCents ?? 0,
      dueDate: l?.dueDate ? l.dueDate.toISOString().slice(0, 10) : null,
      holdDays: r.tiendaApartarDias,
      reason: l ? l.cancelReason : x.rejectReason,
      createdAt: x.createdAt.toISOString(),
      store: {
        name: r.name,
        slug: r.slug,
        style: r.cartaStyle,
        color: r.cartaColor,
        whatsapp: whatsappNumber(r.tiendaWhatsapp),
        address: r.address,
      },
    };
  }
}

function itemsOf(json: Prisma.JsonValue): RequestItem[] {
  return Array.isArray(json) ? (json as unknown as RequestItem[]) : [];
}

// ─────────────────────────── Validación y rutas ───────────────────────────

class ItemDto {
  @IsUUID('4', { message: 'Alguna prenda no es válida.' })
  variantId: string;

  @IsInt({ message: 'La cantidad debe ser un número entero.' })
  @Min(1, { message: 'La cantidad debe ser al menos 1.' })
  @Max(60)
  quantity: number;
}

class CreateDto {
  @IsUUID('4', { message: 'Falta el identificador del apartado.' })
  clientId: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Agrega al menos una prenda.' })
  @ArrayMaxSize(40, { message: 'Demasiadas prendas distintas en un apartado.' })
  @ValidateNested({ each: true })
  @Type(() => ItemDto)
  items: ItemDto[];

  /** Aceptación del aviso de privacidad (obligatoria para apartar). */
  @Equals(true, { message: 'Debes aceptar el aviso de privacidad para apartar.' })
  privacyAccepted: boolean;

  @Transform(trim)
  @IsString({ message: 'Escribe tu nombre.' })
  @Length(2, 80, { message: 'Escribe tu nombre (entre 2 y 80 caracteres).' })
  customerName: string;

  @Transform(trim)
  @Matches(/^[\d\s+-]{7,16}$/, { message: 'Escribe un número de celular válido.' })
  phone: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Transform(trim)
  @IsString()
  @MaxLength(250, { message: 'La nota admite hasta 250 caracteres.' })
  notes?: string | null;
}

class RejectDto {
  @Transform(trim)
  @IsString({ message: 'Escribe el motivo.' })
  @Length(3, 200, { message: 'Escribe el motivo (entre 3 y 200 caracteres).' })
  reason: string;
}

@Controller()
export class LayawayRequestsController {
  constructor(private readonly svc: LayawayRequestsService) {}

  @Public()
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  @Post('tienda-publica/:slug/apartados')
  @HttpCode(200)
  create(@Param('slug') slug: string, @Body() dto: CreateDto): Promise<PublicStoreLayawayDto> {
    return this.svc.create(slug, dto as CreateStoreLayawayRequest);
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('tienda-publica/apartado/:token')
  tracking(@Param('token') token: string): Promise<PublicStoreLayawayDto> {
    return this.svc.tracking(token);
  }

  @Roles('CAJERO')
  @Get('layaway-requests')
  pending(): Promise<LayawayRequestDto[]> {
    return this.svc.pending();
  }

  @Roles('CAJERO')
  @Post('layaway-requests/:id/confirm')
  @HttpCode(200)
  confirm(
    @Param('id', UUID) id: string,
    @CurrentUser() actor: AuthUser,
  ): Promise<{ layawayId: string }> {
    return this.svc.confirm(id, actor);
  }

  @Roles('CAJERO')
  @Post('layaway-requests/:id/reject')
  @HttpCode(204)
  reject(
    @Param('id', UUID) id: string,
    @Body() dto: RejectDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<void> {
    return this.svc.reject(id, dto.reason, actor);
  }
}

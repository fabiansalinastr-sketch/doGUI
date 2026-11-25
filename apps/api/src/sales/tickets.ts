import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  type AuthUser,
  type CreateSaleTicketRequest,
  MAX_SALE_LINES,
  type SaleItemInput,
  type SaleTicketDto,
  type SaleTicketStatus,
  type SellerSalesDto,
  validateRange,
  variantLabel,
} from '@dogui/shared';
import { type Prisma } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { BadRequestException } from '@nestjs/common';
import { CurrentUser, Roles } from '../auth/decorators';
import { isUniqueViolation } from '../common/prisma-errors';
import { trim } from '../common/dto';
import { requireRestaurantId } from '../tenancy/tenant-context';
import { TenantPrismaService } from '../tenancy/tenant-prisma.service';
import { SalesService } from './sales.service';

const UUID = new ParseUUIDPipe({ version: '4' });
const INCLUDE = {
  seller: { select: { name: true } },
  sale: { select: { id: true, number: true } },
} satisfies Prisma.SaleTicketInclude;
type Row = Prisma.SaleTicketGetPayload<{ include: typeof INCLUDE }>;

/**
 * Tickets de los vendedores: el vendedor arma la venta y la manda a caja con un número; la caja
 * la abre en Vender, la cobra y la venta queda a nombre del vendedor (ventas por vendedor).
 */
@Injectable()
export class TicketsService {
  constructor(
    private readonly tp: TenantPrismaService,
    private readonly sales: SalesService,
  ) {}

  async create(dto: CreateSaleTicketRequest, actor: AuthUser): Promise<SaleTicketDto> {
    const again = await this.tp.db.saleTicket.findFirst({ where: { clientId: dto.clientId } });
    if (again) return this.get(again.id);
    // Las prendas deben existir, venderse y tener stock en este momento.
    await this.sales.variantLines(dto.items);
    const restaurantId = requireRestaurantId();
    let id = '';
    try {
      await this.tp.db.$transaction(async (tx) => {
        const seq = await tx.restaurant.update({
          where: { id: restaurantId },
          data: { ticketSeq: { increment: 1 } },
          select: { ticketSeq: true },
        });
        const t = await tx.saleTicket.create({
          data: {
            restaurantId,
            clientId: dto.clientId,
            number: seq.ticketSeq,
            sellerId: actor.id,
            items: dto.items as unknown as Prisma.InputJsonValue,
            customerName: dto.customerName?.trim() || null,
          },
        });
        id = t.id;
      });
    } catch (e) {
      if (isUniqueViolation(e)) {
        const done = await this.tp.db.saleTicket.findFirst({ where: { clientId: dto.clientId } });
        if (done) return this.get(done.id);
      }
      throw e;
    }
    return this.get(id);
  }

  /** Caja: los abiertos de todos. Vendedor: los suyos de hoy (y abiertos de antes). */
  async list(actor: AuthUser): Promise<SaleTicketDto[]> {
    const since = new Date(Date.now() - 16 * 3600_000);
    const rows = await this.tp.db.saleTicket.findMany({
      where:
        actor.role === 'VENDEDOR'
          ? { sellerId: actor.id, OR: [{ status: 'ABIERTO' }, { createdAt: { gte: since } }] }
          : { status: 'ABIERTO' },
      orderBy: { createdAt: 'asc' },
      take: 100,
      include: INCLUDE,
    });
    return this.toDtos(rows);
  }

  async get(id: string): Promise<SaleTicketDto> {
    const t = await this.tp.db.saleTicket.findUnique({ where: { id }, include: INCLUDE });
    if (!t) throw new NotFoundException('No se encontró el ticket.');
    return (await this.toDtos([t]))[0]!;
  }

  /** Vendedores activos (para elegir quién atendió una venta hecha en caja). */
  sellers(): Promise<{ id: string; name: string }[]> {
    return this.tp.db.user.findMany({
      where: { role: 'VENDEDOR', active: true, deletedAt: null },
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    });
  }

  /** Anular: el vendedor los suyos; caja y dueño cualquiera. */
  async cancel(id: string, actor: AuthUser): Promise<SaleTicketDto> {
    const t = await this.tp.db.saleTicket.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('No se encontró el ticket.');
    if (actor.role === 'VENDEDOR' && t.sellerId !== actor.id) {
      throw new ForbiddenException('Ese ticket es de otro vendedor.');
    }
    const { count } = await this.tp.db.saleTicket.updateMany({
      where: { id, status: 'ABIERTO' },
      data: { status: 'ANULADO' },
    });
    if (count !== 1) throw new ConflictException('Ese ticket ya no está abierto.');
    return this.get(id);
  }

  /** Ventas por vendedor en el periodo (sin las anuladas); las de la caja van aparte. */
  async sellerSales(from: string, to: string, today: string): Promise<SellerSalesDto> {
    const error = validateRange({ from, to }, today);
    if (error) throw new BadRequestException(error);
    // Días de Ecuador (UTC−5, sin horario de verano).
    const start = new Date(`${from}T05:00:00Z`);
    const end = new Date(new Date(`${to}T05:00:00Z`).getTime() + 24 * 3600_000);
    const sales = await this.tp.db.sale.findMany({
      where: { status: 'VENDIDA', createdAt: { gte: start, lt: end } },
      select: {
        totalCents: true,
        sellerId: true,
        seller: { select: { name: true } },
        items: { select: { quantity: true, variantId: true } },
      },
    });
    const by = new Map<string, SellerSalesDto['rows'][number]>();
    for (const s of sales) {
      const key = s.sellerId ?? 'caja';
      const r = by.get(key) ?? {
        sellerId: s.sellerId,
        name: s.seller?.name ?? 'Caja (sin vendedor)',
        sales: 0,
        units: 0,
        totalCents: 0,
      };
      r.sales += 1;
      r.totalCents += s.totalCents;
      r.units += s.items.filter((i) => i.variantId).reduce((n, i) => n + i.quantity, 0);
      by.set(key, r);
    }
    return { from, to, rows: [...by.values()].sort((a, b) => b.totalCents - a.totalCents) };
  }

  private async toDtos(rows: Row[]): Promise<SaleTicketDto[]> {
    const ids = [...new Set(rows.flatMap((t) => itemsOf(t).map((i) => i.variantId)))];
    const variants = ids.length
      ? await this.tp.db.productVariant.findMany({
          where: { id: { in: ids } },
          include: { product: true },
        })
      : [];
    const byId = new Map(variants.map((v) => [v.id, v]));
    return rows.map((t) => {
      const items = itemsOf(t).map((i) => {
        const v = byId.get(i.variantId);
        return {
          variantId: i.variantId,
          productName: v?.product.name ?? 'Prenda',
          variantLabel: v ? variantLabel(v) : '',
          quantity: i.quantity,
          unitPriceCents: v ? (v.priceCents ?? v.product.priceCents) : 0,
          stock: v?.stock ?? 0,
        };
      });
      return {
        id: t.id,
        number: t.number,
        status: t.status as SaleTicketStatus,
        sellerId: t.sellerId,
        sellerName: t.seller.name,
        customerName: t.customerName,
        createdAt: t.createdAt.toISOString(),
        saleId: t.sale?.id ?? null,
        saleNumber: t.sale?.number ?? null,
        items,
        totalCents: items.reduce((s, i) => s + i.unitPriceCents * i.quantity, 0),
      };
    });
  }
}

function itemsOf(t: { items: Prisma.JsonValue }): SaleItemInput[] {
  return Array.isArray(t.items) ? (t.items as unknown as SaleItemInput[]) : [];
}

class TicketItemDto {
  @IsUUID('4', { message: 'Prenda no válida.' })
  variantId: string;

  @IsInt({ message: 'La cantidad debe ser un número entero.' })
  @Min(1)
  @Max(999)
  quantity: number;
}

class CreateTicketDto {
  @IsUUID('4', { message: 'Falta el identificador del ticket.' })
  clientId: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Agrega al menos una prenda.' })
  @ArrayMaxSize(MAX_SALE_LINES)
  @ValidateNested({ each: true })
  @Type(() => TicketItemDto)
  items: TicketItemDto[];

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Transform(trim)
  @IsString()
  @MaxLength(80)
  customerName?: string | null;
}

class RangeQuery {
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La fecha inicial no es válida.' })
  from: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La fecha final no es válida.' })
  to: string;
}

@Controller()
export class TicketsController {
  constructor(private readonly svc: TicketsService) {}

  @Roles('VENDEDOR', 'CAJERO')
  @Get('sale-tickets')
  list(@CurrentUser() actor: AuthUser): Promise<SaleTicketDto[]> {
    return this.svc.list(actor);
  }

  @Roles('VENDEDOR', 'CAJERO')
  @Post('sale-tickets')
  @HttpCode(200)
  create(@Body() dto: CreateTicketDto, @CurrentUser() actor: AuthUser): Promise<SaleTicketDto> {
    return this.svc.create(dto as CreateSaleTicketRequest, actor);
  }

  @Roles('VENDEDOR', 'CAJERO')
  @Post('sale-tickets/:id/cancel')
  @HttpCode(200)
  cancel(@Param('id', UUID) id: string, @CurrentUser() actor: AuthUser): Promise<SaleTicketDto> {
    return this.svc.cancel(id, actor);
  }

  @Roles('CAJERO')
  @Get('sellers')
  sellers(): Promise<{ id: string; name: string }[]> {
    return this.svc.sellers();
  }

  @Roles('DUENO')
  @Get('reports/sellers')
  sellerSales(@Query() q: RangeQuery): Promise<SellerSalesDto> {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(
      new Date(),
    );
    return this.svc.sellerSales(q.from, q.to, today);
  }
}

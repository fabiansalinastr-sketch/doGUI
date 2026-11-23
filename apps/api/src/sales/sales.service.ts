import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type AuthUser,
  BillingError,
  calculateBill,
  type CreateSaleRequest,
  type CustomerIdType,
  type PayMethod,
  type RateTotals,
  type SaleDto,
  type SaleListItemDto,
  variantLabel,
  type VoidSaleRequest,
} from '@dogui/shared';
import { type Prisma } from '@prisma/client';
import { BillingService } from '../cash/billing.service';
import { CashSessionsService } from '../cash/cash-sessions.service';
import { isUniqueViolation } from '../common/prisma-errors';
import { requireRestaurantId } from '../tenancy/tenant-context';
import { type TenantClient, TenantPrismaService } from '../tenancy/tenant-prisma.service';

type Tx = Parameters<Parameters<TenantClient['$transaction']>[0]>[0];

const SALE_INCLUDE = {
  items: true,
  payments: { orderBy: { createdAt: 'asc' } },
  createdBy: { select: { name: true } },
  voidedBy: { select: { name: true } },
  restaurant: {
    select: { name: true, legalName: true, ruc: true, address: true, phone: true },
  },
} satisfies Prisma.SaleInclude;

type SaleRow = Prisma.SaleGetPayload<{ include: typeof SALE_INCLUDE }>;

/** Ventas de mostrador de una tienda: cobro, comprobante, stock y anulación. */
@Injectable()
export class SalesService {
  constructor(
    private readonly tp: TenantPrismaService,
    private readonly cash: CashSessionsService,
    private readonly billing: BillingService,
  ) {}

  async create(
    dto: CreateSaleRequest,
    actor: AuthUser,
  ): Promise<{ sale: SaleDto; changeCents: number }> {
    // Reintento del mismo cobro (se cortó la conexión): se devuelve la venta ya hecha.
    const again = await this.tp.db.sale.findFirst({ where: { clientId: dto.clientId } });
    if (again)
      return { sale: await this.get(again.id), changeCents: changeOf(await this.get(again.id)) };

    const session = await this.cash.requireOpen();
    const r = await this.tp.db.restaurant.findFirstOrThrow();

    // Una línea por prenda (se suman las repetidas).
    const qty = new Map<string, number>();
    for (const i of dto.items) qty.set(i.variantId, (qty.get(i.variantId) ?? 0) + i.quantity);
    const variants = await this.tp.db.productVariant.findMany({
      where: { id: { in: [...qty.keys()] } },
      include: { product: true },
    });
    if (variants.length !== qty.size) {
      throw new BadRequestException('Alguna prenda ya no existe. Vuelve a escanearla.');
    }
    for (const v of variants) {
      if (!v.active || v.product.archivedAt) {
        throw new BadRequestException(`${v.product.name} ${variantLabel(v)} ya no se vende.`);
      }
      const want = qty.get(v.id)!;
      if (v.stock < want) {
        throw new ConflictException(
          `Solo hay ${Math.max(v.stock, 0)} de ${v.product.name} ${variantLabel(v)}. ` +
            'Si hay más en la tienda, regístralo en Entrada de mercadería.',
        );
      }
    }
    const lines = variants.map((v) => ({
      v,
      quantity: qty.get(v.id)!,
      unitPriceCents: v.priceCents ?? v.product.priceCents,
      ivaRateBp: v.product.ivaRateBp ?? r.ivaRateBp,
    }));

    let totals;
    try {
      totals = calculateBill(
        lines,
        {
          ivaRateBp: r.ivaRateBp,
          pricesIncludeIva: r.pricesIncludeIva,
          serviceEnabled: false,
          serviceRateBp: 0,
        },
        dto.discount ? { type: dto.discount.type, value: dto.discount.value } : null,
      );
    } catch (e) {
      if (e instanceof BillingError) throw new BadRequestException(e.message);
      throw e;
    }
    if (dto.discount && actor.role !== 'DUENO') {
      throw new ForbiddenException('Solo el dueño puede dar descuentos.');
    }

    const changeCents =
      totals.totalCents === 0
        ? 0
        : await this.billing.checkPayments(dto.payments, totals.totalCents);
    if (totals.totalCents === 0 && dto.payments.length > 0) {
      throw new BadRequestException('Una venta de $0 no lleva pagos.');
    }
    const customer = await this.billing.resolveCustomer(
      dto.customer,
      totals.totalCents,
      r.consumidorFinalLimitCents,
    );

    const restaurantId = requireRestaurantId();
    let saleId = '';
    try {
      await this.tp.db.$transaction(async (tx) => {
        // Mismo correlativo que los comprobantes del negocio: sin huecos ni repetidos.
        const seq = await tx.restaurant.update({
          where: { id: restaurantId },
          data: { invoiceSeq: { increment: 1 } },
        });
        const number = `${seq.invoiceEstablishment}-${seq.invoiceEmissionPoint}-${String(seq.invoiceSeq).padStart(9, '0')}`;
        const sale = await tx.sale.create({
          data: {
            restaurantId,
            clientId: dto.clientId,
            cashSessionId: session.id,
            number,
            sequential: seq.invoiceSeq,
            customerId: customer.record?.id ?? null,
            ...customer.invoice,
            aNombreDe:
              dto.customer.idType === 'CONSUMIDOR_FINAL' ? dto.customer.name?.trim() || null : null,
            ivaRateBp: r.ivaRateBp,
            pricesIncludeIva: r.pricesIncludeIva,
            grossCents: totals.grossCents,
            discountCents: totals.discountCents,
            discountReason: dto.discount?.reason?.trim() || null,
            baseCents: totals.baseCents,
            ivaCents: totals.ivaCents,
            totalCents: totals.totalCents,
            taxBreakdown: totals.byRate as unknown as Prisma.InputJsonValue,
            createdById: actor.id,
          },
        });
        saleId = sale.id;
        await tx.saleItem.createMany({
          data: lines.map((l) => ({
            restaurantId,
            saleId: sale.id,
            variantId: l.v.id,
            productName: l.v.product.name,
            variantLabel: variantLabel(l.v),
            barcode: l.v.barcode,
            quantity: l.quantity,
            unitPriceCents: l.unitPriceCents,
            ivaRateBp: l.ivaRateBp,
            unitCostCents: l.v.costCents,
          })),
        });
        await tx.salePayment.createMany({
          data: dto.payments.map((p) => {
            const received = p.method === 'EFECTIVO' ? (p.receivedCents ?? p.amountCents) : null;
            return {
              restaurantId,
              saleId: sale.id,
              cashSessionId: session.id,
              method: p.method,
              amountCents: p.amountCents,
              receivedCents: received,
              changeCents: received === null ? null : received - p.amountCents,
              reference: p.reference?.trim() || null,
              payerName: p.method === 'TRANSFERENCIA' ? p.payerName?.trim() || null : null,
              proofMediaId: p.method === 'TRANSFERENCIA' ? (p.proofMediaId ?? null) : null,
              createdById: actor.id,
            };
          }),
        });
        for (const l of lines) {
          await moveStock(tx, l.v.id, -l.quantity, 'VENTA', `Venta ${number}`, actor);
        }
      });
    } catch (e) {
      // Dos toques seguidos con el mismo id: la otra petición ya la registró.
      if (isUniqueViolation(e)) {
        const done = await this.tp.db.sale.findFirst({ where: { clientId: dto.clientId } });
        if (done) return { sale: await this.get(done.id), changeCents };
      }
      throw e;
    }
    return { sale: await this.get(saleId), changeCents };
  }

  /** Anular: la mercadería vuelve al stock y el dinero sale de la caja abierta. */
  async void(id: string, dto: VoidSaleRequest, actor: AuthUser): Promise<SaleDto> {
    const session = await this.cash.requireOpen();
    const sale = await this.tp.db.sale.findUnique({ where: { id }, include: { items: true } });
    if (!sale) throw new NotFoundException('No se encontró la venta.');
    if (sale.status !== 'VENDIDA') throw new ConflictException('Esta venta ya está anulada.');
    await this.tp.db.$transaction(async (tx) => {
      const { count } = await tx.sale.updateMany({
        where: { id, status: 'VENDIDA' },
        data: {
          status: 'ANULADA',
          voidedAt: new Date(),
          voidedById: actor.id,
          voidReason: dto.reason.trim(),
          voidCashSessionId: session.id,
          refundMethod: dto.refundMethod,
        },
      });
      if (count !== 1) throw new ConflictException('Esta venta ya está anulada.');
      for (const i of sale.items) {
        await moveStock(
          tx,
          i.variantId,
          i.quantity,
          'DEVOLUCION',
          `Anulación ${sale.number}`,
          actor,
        );
      }
    });
    return this.get(id);
  }

  async list(q?: string): Promise<SaleListItemDto[]> {
    const term = q?.trim();
    const rows = await this.tp.db.sale.findMany({
      where: term
        ? {
            OR: [
              { number: { contains: term } },
              { customerName: { contains: term, mode: 'insensitive' } },
              { customerIdNumber: { contains: term } },
            ],
          }
        : {},
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        items: { select: { quantity: true } },
        createdBy: { select: { name: true } },
      },
    });
    return rows.map((s) => ({
      id: s.id,
      number: s.number,
      status: s.status as SaleListItemDto['status'],
      createdAt: s.createdAt.toISOString(),
      customerName: s.aNombreDe ? `${s.aNombreDe} (consumidor final)` : s.customerName,
      units: s.items.reduce((n, i) => n + i.quantity, 0),
      totalCents: s.totalCents,
      byName: s.createdBy.name,
    }));
  }

  async get(id: string): Promise<SaleDto> {
    const s = await this.tp.db.sale.findUnique({ where: { id }, include: SALE_INCLUDE });
    if (!s) throw new NotFoundException('No se encontró la venta.');
    return toSaleDto(s);
  }
}

export async function moveStock(
  tx: Tx,
  variantId: string,
  quantity: number,
  kind: 'VENTA' | 'DEVOLUCION',
  note: string,
  actor: AuthUser,
): Promise<void> {
  if (quantity < 0) {
    // Solo descuenta si alcanza: dos cajas no venden la última prenda a la vez.
    const { count } = await tx.productVariant.updateMany({
      where: { id: variantId, stock: { gte: -quantity } },
      data: { stock: { increment: quantity } },
    });
    if (count !== 1) {
      throw new ConflictException('Otra venta se llevó la última prenda. Revisa el stock.');
    }
  } else {
    await tx.productVariant.update({
      where: { id: variantId },
      data: { stock: { increment: quantity } },
    });
  }
  const v = await tx.productVariant.findUniqueOrThrow({ where: { id: variantId } });
  await tx.stockMovement.create({
    data: {
      restaurantId: requireRestaurantId(),
      variantId,
      kind,
      quantity,
      unitCostCents: null,
      stockAfter: v.stock,
      costAfter: v.costCents,
      note,
      createdById: actor.id,
    },
  });
}

function changeOf(s: SaleDto): number {
  return s.payments.reduce((n, p) => n + (p.changeCents ?? 0), 0);
}

function toSaleDto(s: SaleRow): SaleDto {
  const sale: SaleDto = {
    id: s.id,
    number: s.number,
    status: s.status as SaleDto['status'],
    createdAt: s.createdAt.toISOString(),
    byName: s.createdBy.name,
    business: s.restaurant,
    customer: {
      idType: s.customerIdType as CustomerIdType,
      idNumber: s.customerIdNumber,
      name: s.customerName,
      email: s.customerEmail,
      aNombreDe: s.aNombreDe,
    },
    items: s.items.map((i) => ({
      productName: i.productName,
      variantLabel: i.variantLabel,
      barcode: i.barcode,
      quantity: i.quantity,
      unitPriceCents: i.unitPriceCents,
      ivaRateBp: i.ivaRateBp,
      totalCents: i.unitPriceCents * i.quantity,
    })),
    pricesIncludeIva: s.pricesIncludeIva,
    grossCents: s.grossCents,
    discountCents: s.discountCents,
    discountReason: s.discountReason,
    baseCents: s.baseCents,
    ivaCents: s.ivaCents,
    totalCents: s.totalCents,
    byRate: s.taxBreakdown as unknown as RateTotals[],
    payments: s.payments.map((p) => ({
      method: p.method as PayMethod,
      amountCents: p.amountCents,
      receivedCents: p.receivedCents,
      changeCents: p.changeCents,
      reference: p.reference,
      payerName: p.payerName,
    })),
    changeCents: 0,
    voided:
      s.voidedAt && s.refundMethod
        ? {
            at: s.voidedAt.toISOString(),
            byName: s.voidedBy?.name ?? '',
            reason: s.voidReason ?? '',
            refundMethod: s.refundMethod as PayMethod,
          }
        : null,
  };
  sale.changeCents = changeOf(sale);
  return sale;
}

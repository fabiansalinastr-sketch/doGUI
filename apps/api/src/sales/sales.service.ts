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

/** Línea de una venta tal como se guarda (variantId null = el envío de un pedido online). */
interface SaleLine {
  variantId: string | null;
  productName: string;
  variantLabel: string;
  barcode: string;
  quantity: number;
  unitPriceCents: number;
  ivaRateBp: number;
  unitCostCents: number;
}

/** Líneas para cobrar un pedido de la tienda online: sus prendas y el envío (IVA general). */
export async function storeOrderLines(
  db: TenantClient,
  orderId: string,
  generalIvaBp: number,
): Promise<SaleLine[]> {
  const o = await db.storeOrder.findUniqueOrThrow({
    where: { id: orderId },
    include: { items: { include: { variant: { include: { product: true } } } } },
  });
  const lines: SaleLine[] = o.items.map((i) => ({
    variantId: i.variantId,
    productName: i.productName,
    variantLabel: i.variantLabel,
    barcode: i.variant.barcode,
    quantity: i.quantity,
    unitPriceCents: i.unitPriceCents,
    ivaRateBp: i.variant.product.ivaRateBp ?? generalIvaBp,
    unitCostCents: i.variant.costCents,
  }));
  if (o.shippingCents > 0) {
    lines.push({
      variantId: null,
      productName: 'Envío a domicilio',
      variantLabel: o.zoneName ?? '',
      barcode: '',
      quantity: 1,
      unitPriceCents: o.shippingCents,
      ivaRateBp: generalIvaBp,
      unitCostCents: 0,
    });
  }
  return lines;
}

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
    if (dto.discount && actor.role !== 'DUENO') {
      throw new ForbiddenException('Solo el dueño puede dar descuentos.');
    }
    const lines: SaleLine[] = variants.map((v) => ({
      variantId: v.id,
      productName: v.product.name,
      variantLabel: variantLabel(v),
      barcode: v.barcode,
      quantity: qty.get(v.id)!,
      unitPriceCents: v.priceCents ?? v.product.priceCents,
      ivaRateBp: v.product.ivaRateBp ?? r.ivaRateBp,
      unitCostCents: v.costCents,
    }));
    return this.persist(
      {
        clientId: dto.clientId,
        lines,
        discount: dto.discount ?? null,
        customer: dto.customer,
        payments: dto.payments,
        storeOrderId: null,
        takeStock: true,
      },
      actor,
    );
  }

  /**
   * Cobra en caja un pedido de la tienda online: venta con comprobante y su envío como una línea
   * más. El stock no se vuelve a descontar (se descontó al confirmar el pedido).
   */
  async chargeStoreOrder(
    orderId: string,
    dto: Pick<CreateSaleRequest, 'clientId' | 'customer' | 'payments'>,
    actor: AuthUser,
  ): Promise<{ sale: SaleDto; changeCents: number }> {
    const again = await this.tp.db.sale.findFirst({ where: { clientId: dto.clientId } });
    if (again)
      return { sale: await this.get(again.id), changeCents: changeOf(await this.get(again.id)) };
    const o = await this.tp.db.storeOrder.findUnique({
      where: { id: orderId },
      include: { sale: true },
    });
    if (!o) throw new NotFoundException('No se encontró el pedido.');
    if (o.sale) throw new ConflictException(`Este pedido ya se cobró (venta ${o.sale.number}).`);
    if (o.status === 'NUEVO') throw new ConflictException('Confirma el pedido antes de cobrarlo.');
    if (o.status === 'CANCELADO') throw new ConflictException('Este pedido está cancelado.');
    const r = await this.tp.db.restaurant.findFirstOrThrow();
    return this.persist(
      {
        clientId: dto.clientId,
        lines: await storeOrderLines(this.tp.db, o.id, r.ivaRateBp),
        discount: null,
        customer: dto.customer,
        payments: dto.payments,
        storeOrderId: o.id,
        takeStock: false,
      },
      actor,
    );
  }

  /** Calcula, valida el pago y guarda la venta (y descuenta el stock si corresponde). */
  private async persist(
    input: {
      clientId: string;
      lines: SaleLine[];
      discount: CreateSaleRequest['discount'];
      customer: CreateSaleRequest['customer'];
      payments: CreateSaleRequest['payments'];
      storeOrderId: string | null;
      takeStock: boolean;
    },
    actor: AuthUser,
  ): Promise<{ sale: SaleDto; changeCents: number }> {
    const session = await this.cash.requireOpen();
    const r = await this.tp.db.restaurant.findFirstOrThrow();
    const { lines, discount, customer: customerIn, payments } = input;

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
        discount ? { type: discount.type, value: discount.value } : null,
      );
    } catch (e) {
      if (e instanceof BillingError) throw new BadRequestException(e.message);
      throw e;
    }

    const changeCents =
      totals.totalCents === 0 ? 0 : await this.billing.checkPayments(payments, totals.totalCents);
    if (totals.totalCents === 0 && payments.length > 0) {
      throw new BadRequestException('Una venta de $0 no lleva pagos.');
    }
    const customer = await this.billing.resolveCustomer(
      customerIn,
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
            clientId: input.clientId,
            cashSessionId: session.id,
            number,
            sequential: seq.invoiceSeq,
            customerId: customer.record?.id ?? null,
            ...customer.invoice,
            aNombreDe:
              customerIn.idType === 'CONSUMIDOR_FINAL' ? customerIn.name?.trim() || null : null,
            ivaRateBp: r.ivaRateBp,
            pricesIncludeIva: r.pricesIncludeIva,
            grossCents: totals.grossCents,
            discountCents: totals.discountCents,
            discountReason: discount?.reason?.trim() || null,
            baseCents: totals.baseCents,
            ivaCents: totals.ivaCents,
            totalCents: totals.totalCents,
            taxBreakdown: totals.byRate as unknown as Prisma.InputJsonValue,
            createdById: actor.id,
            storeOrderId: input.storeOrderId,
          },
        });
        saleId = sale.id;
        await tx.saleItem.createMany({
          data: lines.map((l) => ({ restaurantId, saleId: sale.id, ...l })),
        });
        await tx.salePayment.createMany({
          data: payments.map((p) => {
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
        if (input.takeStock) {
          for (const l of lines) {
            if (l.variantId) {
              await moveStock(tx, l.variantId, -l.quantity, 'VENTA', `Venta ${number}`, actor);
            }
          }
        }
        if (input.storeOrderId) {
          await tx.storeOrder.update({
            where: { id: input.storeOrderId },
            data: { paidAt: new Date() },
          });
        }
      });
    } catch (e) {
      // Dos toques seguidos con el mismo id: la otra petición ya la registró.
      if (isUniqueViolation(e)) {
        const done = await this.tp.db.sale.findFirst({ where: { clientId: input.clientId } });
        if (done) return { sale: await this.get(done.id), changeCents };
        if (input.storeOrderId) throw new ConflictException('Este pedido ya se cobró.');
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
      // El pedido online que cobraba esta venta queda cancelado (sus prendas vuelven abajo).
      if (sale.storeOrderId) {
        await tx.storeOrder.update({
          where: { id: sale.storeOrderId },
          data: {
            status: 'CANCELADO',
            cancelReason: `Venta ${sale.number} anulada: ${dto.reason.trim()}`,
            stockTaken: false,
            paidAt: null,
          },
        });
      }
      for (const i of sale.items) {
        if (!i.variantId) continue;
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

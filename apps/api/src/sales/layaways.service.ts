import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type AuthUser,
  calculateBill,
  type CancelLayawayRequest,
  type CompleteLayawayRequest,
  type CreateLayawayRequest,
  formatCents,
  type LayawayDto,
  type LayawayStatus,
  localDateKey,
  type PaymentInput,
  type PayMethod,
  type SaleDto,
} from '@dogui/shared';
import { type Prisma } from '@prisma/client';
import { BillingService } from '../cash/billing.service';
import { CashSessionsService } from '../cash/cash-sessions.service';
import { isUniqueViolation } from '../common/prisma-errors';
import { requireRestaurantId } from '../tenancy/tenant-context';
import { TenantPrismaService } from '../tenancy/tenant-prisma.service';
import { moveStock, SalesService, type Tx } from './sales.service';

const INCLUDE = {
  items: true,
  payments: { orderBy: { createdAt: 'asc' }, include: { createdBy: { select: { name: true } } } },
  createdBy: { select: { name: true } },
  sale: { select: { id: true, number: true } },
} satisfies Prisma.LayawayInclude;
type Row = Prisma.LayawayGetPayload<{ include: typeof INCLUDE }>;

/**
 * Apartados: separar prendas con un abono (salen del stock), abonar, liquidar (se emite la venta
 * completa, pagada con los abonos) o cancelar (las prendas vuelven y se decide si se devuelve lo
 * abonado). Cada abono entra a la caja abierta del día.
 */
@Injectable()
export class LayawaysService {
  constructor(
    private readonly tp: TenantPrismaService,
    private readonly cash: CashSessionsService,
    private readonly billing: BillingService,
    private readonly sales: SalesService,
  ) {}

  async list(open: boolean): Promise<LayawayDto[]> {
    const rows = await this.tp.db.layaway.findMany({
      where: open ? { status: 'ACTIVO' } : {},
      orderBy: open ? { createdAt: 'asc' } : { createdAt: 'desc' },
      take: open ? 300 : 100,
      include: INCLUDE,
    });
    const r = await this.tp.db.restaurant.findFirstOrThrow({ select: { timezone: true } });
    const today = localDateKey(new Date(), r.timezone);
    return rows.map((x) => toDto(x, today));
  }

  async get(id: string): Promise<LayawayDto> {
    const r = await this.tp.db.restaurant.findFirstOrThrow({ select: { timezone: true } });
    return toDto(await this.find(id), localDateKey(new Date(), r.timezone));
  }

  async create(dto: CreateLayawayRequest, actor: AuthUser): Promise<LayawayDto> {
    const again = await this.tp.db.layaway.findFirst({ where: { clientId: dto.clientId } });
    if (again) return this.get(again.id);
    const r = await this.tp.db.restaurant.findFirstOrThrow();
    const lines = await this.sales.variantLines(dto.items);
    const total = calculateBill(lines, {
      ivaRateBp: r.ivaRateBp,
      pricesIncludeIva: r.pricesIncludeIva,
      serviceEnabled: false,
      serviceRateBp: 0,
    }).totalCents;
    const deposit = dto.payments.reduce((s, p) => s + p.amountCents, 0);
    if (deposit >= total) {
      throw new BadRequestException(
        'El abono cubre todo: haz una venta normal en lugar de un apartado.',
      );
    }
    const session = dto.payments.length > 0 ? await this.cash.requireOpen() : null;
    if (dto.payments.length > 0) await this.billing.checkPayments(dto.payments, deposit);

    const restaurantId = requireRestaurantId();
    let id = '';
    try {
      await this.tp.db.$transaction(async (tx) => {
        const seq = await tx.restaurant.update({
          where: { id: restaurantId },
          data: { layawaySeq: { increment: 1 } },
          select: { layawaySeq: true },
        });
        const l = await tx.layaway.create({
          data: {
            restaurantId,
            clientId: dto.clientId,
            number: seq.layawaySeq,
            customerName: dto.customerName.trim(),
            phone: dto.phone?.trim() || null,
            notes: dto.notes?.trim() || null,
            dueDate: dto.dueDate ? new Date(`${dto.dueDate}T00:00:00Z`) : null,
            totalCents: total,
            paidCents: deposit,
            createdById: actor.id,
          },
        });
        id = l.id;
        await tx.layawayItem.createMany({
          data: lines.map((x) => ({
            restaurantId,
            layawayId: l.id,
            variantId: x.variantId!,
            productName: x.productName,
            variantLabel: x.variantLabel,
            barcode: x.barcode,
            quantity: x.quantity,
            unitPriceCents: x.unitPriceCents,
            ivaRateBp: x.ivaRateBp,
            unitCostCents: x.unitCostCents,
          })),
        });
        if (session) await savePayments(tx, l.id, session.id, dto.payments, actor);
        // Las prendas quedan separadas: salen del stock disponible.
        for (const x of lines) {
          await moveStock(tx, x.variantId!, -x.quantity, 'VENTA', `Apartado #${l.number}`, actor);
        }
      });
    } catch (e) {
      if (isUniqueViolation(e)) {
        const done = await this.tp.db.layaway.findFirst({ where: { clientId: dto.clientId } });
        if (done) return this.get(done.id);
      }
      throw e;
    }
    return this.get(id);
  }

  /** Abono parcial (para el último pago se usa «liquidar», que emite el comprobante). */
  async addPayment(
    id: string,
    payments: PaymentInput[],
    actor: AuthUser,
  ): Promise<{ layaway: LayawayDto; changeCents: number }> {
    const l = await this.find(id);
    if (l.status !== 'ACTIVO') throw new ConflictException('Este apartado ya está cerrado.');
    const amount = payments.reduce((s, p) => s + p.amountCents, 0);
    const balance = l.totalCents - l.paidCents;
    if (amount <= 0) throw new BadRequestException('Escribe cuánto abona.');
    if (amount >= balance) {
      throw new BadRequestException(
        `El saldo es ${formatCents(balance)}: para pagarlo todo usa «Liquidar» (emite el comprobante).`,
      );
    }
    const session = await this.cash.requireOpen();
    const changeCents = await this.billing.checkPayments(payments, amount);
    await this.tp.db.$transaction(async (tx) => {
      const { count } = await tx.layaway.updateMany({
        where: { id, status: 'ACTIVO', paidCents: l.paidCents },
        data: { paidCents: { increment: amount } },
      });
      if (count !== 1) throw new ConflictException('El apartado cambió. Actualiza.');
      await savePayments(tx, id, session.id, payments, actor);
    });
    return { layaway: await this.get(id), changeCents };
  }

  /** Liquidar: se cobra el saldo y se emite la venta completa (pagada con los abonos). */
  async complete(
    id: string,
    dto: CompleteLayawayRequest,
    actor: AuthUser,
  ): Promise<{ sale: SaleDto; changeCents: number }> {
    const l = await this.find(id);
    if (l.status === 'COMPLETADO' && l.sale) {
      return { sale: await this.sales.get(l.sale.id), changeCents: 0 };
    }
    if (l.status !== 'ACTIVO') throw new ConflictException('Este apartado está cancelado.');
    const balance = l.totalCents - l.paidCents;
    const session = await this.cash.requireOpen();
    const changeCents = balance > 0 ? await this.billing.checkPayments(dto.payments, balance) : 0;
    if (balance === 0 && dto.payments.length > 0) {
      throw new BadRequestException('Este apartado ya está pagado.');
    }
    const r = await this.sales.saleFromLayaway(
      id,
      {
        clientId: dto.clientId,
        customer: dto.customer,
        afterSave: async (tx, sale) => {
          const { count } = await tx.layaway.updateMany({
            where: { id, status: 'ACTIVO', paidCents: l.paidCents },
            data: { status: 'COMPLETADO', paidCents: l.totalCents, saleId: sale.id },
          });
          if (count !== 1) throw new ConflictException('El apartado cambió. Actualiza.');
          if (balance > 0) await savePayments(tx, id, session.id, dto.payments, actor);
        },
      },
      actor,
    );
    return { sale: r.sale, changeCents };
  }

  /** Cancelar (dueño): las prendas vuelven al stock; lo abonado se devuelve si se elige. */
  async cancel(id: string, dto: CancelLayawayRequest, actor: AuthUser): Promise<LayawayDto> {
    const l = await this.find(id);
    if (l.status !== 'ACTIVO') throw new ConflictException('Este apartado ya está cerrado.');
    const refund = dto.refund && l.paidCents > 0;
    if (refund && !dto.refundMethod)
      throw new BadRequestException('Elige cómo devuelves el dinero.');
    const session = refund ? await this.cash.requireOpen() : null;
    await this.tp.db.$transaction(async (tx) => {
      const { count } = await tx.layaway.updateMany({
        where: { id, status: 'ACTIVO' },
        data: {
          status: 'CANCELADO',
          cancelledAt: new Date(),
          cancelReason: dto.reason.trim(),
          refundCents: refund ? l.paidCents : 0,
          refundMethod: refund ? (dto.refundMethod as PayMethod) : null,
          refundCashSessionId: session?.id ?? null,
        },
      });
      if (count !== 1) throw new ConflictException('Este apartado ya está cerrado.');
      for (const i of l.items) {
        await moveStock(
          tx,
          i.variantId,
          i.quantity,
          'DEVOLUCION',
          `Apartado #${l.number} cancelado`,
          actor,
        );
      }
    });
    return this.get(id);
  }

  private async find(id: string): Promise<Row> {
    const l = await this.tp.db.layaway.findUnique({ where: { id }, include: INCLUDE });
    if (!l) throw new NotFoundException('No se encontró el apartado.');
    return l;
  }
}

async function savePayments(
  tx: Tx,
  layawayId: string,
  cashSessionId: string,
  payments: PaymentInput[],
  actor: AuthUser,
): Promise<void> {
  await tx.layawayPayment.createMany({
    data: payments.map((p) => {
      const received = p.method === 'EFECTIVO' ? (p.receivedCents ?? p.amountCents) : null;
      return {
        restaurantId: requireRestaurantId(),
        layawayId,
        cashSessionId,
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
}

function toDto(l: Row, today: string): LayawayDto {
  const due = l.dueDate ? l.dueDate.toISOString().slice(0, 10) : null;
  return {
    id: l.id,
    number: l.number,
    status: l.status as LayawayStatus,
    customerName: l.customerName,
    phone: l.phone,
    notes: l.notes,
    dueDate: due,
    overdue: l.status === 'ACTIVO' && !!due && due < today,
    totalCents: l.totalCents,
    paidCents: l.paidCents,
    balanceCents: l.totalCents - l.paidCents,
    items: l.items.map((i) => ({
      productName: i.productName,
      variantLabel: i.variantLabel,
      quantity: i.quantity,
      unitPriceCents: i.unitPriceCents,
    })),
    payments: l.payments.map((p) => ({
      method: p.method as PayMethod,
      amountCents: p.amountCents,
      createdAt: p.createdAt.toISOString(),
      byName: p.createdBy.name,
    })),
    saleId: l.sale?.id ?? null,
    saleNumber: l.sale?.number ?? null,
    createdAt: l.createdAt.toISOString(),
    byName: l.createdBy.name,
    cancelReason: l.cancelReason,
    refundCents: l.refundCents,
  };
}

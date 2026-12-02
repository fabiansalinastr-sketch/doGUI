import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type AuthUser,
  type CashSessionDto,
  DomainEventType,
  SocketEvents,
  summarizeCash,
} from '@dogui/shared';
import { type Prisma } from '@prisma/client';
import { isUniqueViolation } from '../common/prisma-errors';
import { DomainEventsService } from '../events/domain-events.service';
import { RealtimeService } from '../realtime/realtime.service';
import { requireRestaurantId } from '../tenancy/tenant-context';
import { TenantPrismaService } from '../tenancy/tenant-prisma.service';

const SESSION_INCLUDE = {
  openedBy: { select: { name: true } },
  closedBy: { select: { name: true } },
  payments: { select: { method: true, amountCents: true } },
  bills: { select: { status: true } },
  creditNotes: { select: { refundMethod: true, amountCents: true } },
  // Tienda: cobros de ventas en esta caja y ventas anuladas desde esta caja (devoluciones).
  salePayments: { select: { method: true, amountCents: true } },
  salesVoided: { select: { refundMethod: true, totalCents: true } },
  sales: { select: { status: true } },
  // Apartados: abonos que entraron a esta caja y devoluciones al cancelar desde ella.
  layawayPayments: { select: { method: true, amountCents: true } },
  layawayRefunds: { select: { refundMethod: true, refundCents: true } },
} satisfies Prisma.CashSessionInclude;

type SessionWith = Prisma.CashSessionGetPayload<{ include: typeof SESSION_INCLUDE }>;

/** Cobros y devoluciones de la caja: cuentas del restaurante y ventas de la tienda juntas. */
function movements(s: SessionWith) {
  return {
    payments: [...s.payments, ...s.salePayments, ...s.layawayPayments],
    refunds: [
      ...s.creditNotes,
      ...s.layawayRefunds
        .filter((v) => v.refundMethod && v.refundCents > 0)
        .map((v) => ({ refundMethod: v.refundMethod!, amountCents: v.refundCents })),
      ...s.salesVoided
        .filter((v) => v.refundMethod)
        .map((v) => ({ refundMethod: v.refundMethod!, amountCents: v.totalCents })),
    ],
  };
}

function toDto(s: SessionWith): CashSessionDto {
  const m = movements(s);
  const summary = summarizeCash(s.openingCents, m.payments, m.refunds);
  return {
    id: s.id,
    status: s.status,
    openedAt: s.openedAt.toISOString(),
    openedByName: s.openedBy.name,
    openingCents: s.openingCents,
    closedAt: s.closedAt?.toISOString() ?? null,
    closedByName: s.closedBy?.name ?? null,
    totalsByMethod: summary.totalsByMethod,
    totalCents: summary.totalCents,
    // Cerrada: lo que se registró al cerrar (no cambia aunque luego cambie algo).
    expectedCashCents: s.expectedCashCents ?? summary.expectedCashCents,
    countedCashCents: s.countedCashCents,
    differenceCents: s.differenceCents,
    paymentsCount: m.payments.length,
    billsPaid: s.bills.filter((b) => b.status === 'PAGADA').length + s.sales.length,
    refundsCents: summary.refundsCents,
    creditNotesCount: s.creditNotes.length + s.salesVoided.length,
    billsOpen: s.bills.filter((b) => b.status === 'ABIERTA').length,
    driversPending: [],
    notes: s.notes,
  };
}

/** Apertura, consulta y cierre de caja. Una sola caja abierta por restaurante. */
@Injectable()
export class CashSessionsService {
  constructor(
    private readonly tp: TenantPrismaService,
    private readonly realtime: RealtimeService,
    private readonly events: DomainEventsService,
  ) {}

  async current(): Promise<CashSessionDto | null> {
    const s = await this.tp.db.cashSession.findFirst({
      where: { status: 'ABIERTA' },
      include: SESSION_INCLUDE,
    });
    return s ? { ...toDto(s), driversPending: await this.driversPending() } : null;
  }

  /** Cobrado por cada repartidor y todavía no registrado en caja (restaurante y tienda). */
  private async driversPending(): Promise<CashSessionDto['driversPending']> {
    const [web, store] = await Promise.all([
      this.tp.db.webOrder.findMany({
        where: { collectedAt: { not: null }, order: { status: { not: 'CERRADO' } } },
        select: { totalCents: true, driver: { select: { name: true } } },
      }),
      this.tp.db.storeOrder.findMany({
        where: { collectedAt: { not: null }, paidAt: null, status: { not: 'CANCELADO' } },
        select: { totalCents: true, driver: { select: { name: true } } },
      }),
    ]);
    const by = new Map<string, { driverName: string; orders: number; totalCents: number }>();
    for (const o of [...web, ...store]) {
      const name = o.driver?.name ?? 'Sin repartidor';
      const cur = by.get(name) ?? { driverName: name, orders: 0, totalCents: 0 };
      cur.orders += 1;
      cur.totalCents += o.totalCents;
      by.set(name, cur);
    }
    return [...by.values()].sort((a, b) => b.totalCents - a.totalCents);
  }

  async requireOpen() {
    const s = await this.tp.db.cashSession.findFirst({ where: { status: 'ABIERTA' } });
    if (!s) throw new ConflictException('La caja está cerrada. Ábrela antes de cobrar.');
    return s;
  }

  async get(id: string): Promise<CashSessionDto> {
    const s = await this.tp.db.cashSession.findUnique({ where: { id }, include: SESSION_INCLUDE });
    if (!s) throw new NotFoundException('No se encontró la caja.');
    return toDto(s);
  }

  async history(limit = 30): Promise<CashSessionDto[]> {
    const rows = await this.tp.db.cashSession.findMany({
      orderBy: { openedAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 200),
      include: SESSION_INCLUDE,
    });
    return rows.map(toDto);
  }

  async open(
    openingCents: number,
    notes: string | undefined,
    actor: AuthUser,
  ): Promise<CashSessionDto> {
    let id: string;
    try {
      id = await this.tp.db.$transaction(async (tx) => {
        const s = await tx.cashSession.create({
          data: {
            restaurantId: requireRestaurantId(),
            openedById: actor.id,
            openingCents,
            notes: notes ?? null,
          },
        });
        await this.events.record(
          DomainEventType.CAJA_ABIERTA,
          { cashSessionId: s.id, openingCents },
          tx,
        );
        return s.id;
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('Ya hay una caja abierta.');
      throw e;
    }
    this.realtime.toCashiers(SocketEvents.CASH_UPDATED);
    return this.get(id);
  }

  /**
   * Cierre: totales por método, efectivo esperado (inicial + cobros en efectivo), el conteo real
   * que ingresa el cajero y la diferencia (negativa = faltante).
   */
  async close(
    id: string,
    countedCashCents: number,
    notes: string | undefined,
    actor: AuthUser,
  ): Promise<CashSessionDto> {
    const s = await this.tp.db.cashSession.findUnique({ where: { id }, include: SESSION_INCLUDE });
    if (!s) throw new NotFoundException('No se encontró la caja.');
    if (s.status !== 'ABIERTA') throw new ConflictException('Esta caja ya está cerrada.');
    const open = s.bills.filter((b) => b.status === 'ABIERTA').length;
    if (open > 0) {
      throw new ConflictException(
        open === 1
          ? 'Hay 1 cuenta generada sin cobrar en esta caja. Cóbrala o deshaz la división antes de cerrar.'
          : `Hay ${open} cuentas generadas sin cobrar en esta caja. Cóbralas o deshaz la división antes de cerrar.`,
      );
    }
    const m = movements(s);
    const summary = summarizeCash(s.openingCents, m.payments, m.refunds);
    const difference = countedCashCents - summary.expectedCashCents;
    if (difference !== 0 && !notes) {
      throw new BadRequestException('Hay diferencia en el efectivo: escribe una observación.');
    }

    await this.tp.db.$transaction(async (tx) => {
      const { count } = await tx.cashSession.updateMany({
        where: { id, status: 'ABIERTA' },
        data: {
          status: 'CERRADA',
          closedById: actor.id,
          closedAt: new Date(),
          totalsByMethod: summary.totalsByMethod,
          expectedCashCents: summary.expectedCashCents,
          countedCashCents,
          differenceCents: difference,
          notes: notes ?? s.notes,
        },
      });
      if (count !== 1) throw new ConflictException('Esta caja ya está cerrada.');
      await this.events.record(
        DomainEventType.CAJA_CERRADA,
        {
          cashSessionId: id,
          totalsByMethod: summary.totalsByMethod,
          expectedCashCents: summary.expectedCashCents,
          countedCashCents,
          differenceCents: difference,
        },
        tx,
      );
    });
    this.realtime.toCashiers(SocketEvents.CASH_UPDATED);
    return this.get(id);
  }
}

import { randomInt } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  type AssignSellerRequest,
  type CommissionReportDto,
  DomainEventType,
  monthlyRecurringCents,
  type PaySellerRequest,
  SELLER_CODE_ALPHABET,
  sellerCodePrefix,
  type SellerCommissionDto,
  type SellerDto,
  type SellerRequest,
  type SellerUpdateRequest,
  subscriptionOf,
} from '@dogui/shared';
import { Prisma, type Seller } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { type PlatformAdminContext } from './platform-auth';

const blank = (v: string | undefined) => (v === undefined ? undefined : v.trim() || null);

/**
 * Vendedores de doGui: alta con un código único, edición, activar/desactivar y a qué vendedor
 * queda cada negocio. Los vendedores no se borran (sus negocios y comisiones los necesitan):
 * se desactivan.
 */
@Injectable()
export class SellersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(now = new Date()): Promise<SellerDto[]> {
    const sellers = await this.prisma.seller.findMany({
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
      include: {
        restaurants: { select: { plan: true, paidUntil: true, suspendedAt: true } },
      },
    });
    return sellers.map((s) => {
      const subs = s.restaurants.map((r) => ({
        ...subscriptionOf(r.plan, r.paidUntil, now),
        suspended: r.suspendedAt !== null,
      }));
      const paying = subs.filter(
        (x) => !x.suspended && (x.status === 'AL_DIA' || x.status === 'POR_VENCER'),
      );
      return {
        ...toRef(s),
        phone: s.phone,
        email: s.email,
        idNumber: s.idNumber,
        note: s.note,
        active: s.active,
        createdAt: s.createdAt.toISOString(),
        stats: {
          businesses: subs.length,
          trial: subs.filter((x) => !x.suspended && x.status === 'PRUEBA').length,
          paying: paying.length,
          mrrCents: paying.reduce((sum, x) => sum + monthlyRecurringCents(x.plan), 0),
        },
      };
    });
  }

  async create(dto: SellerRequest): Promise<SellerDto> {
    // Código: hasta 3 letras del nombre + 3 al azar (p. ej. ANA7K2). Se reintenta si ya existe.
    for (let attempt = 0; attempt < 10; attempt++) {
      const code =
        sellerCodePrefix(dto.name) +
        Array.from({ length: 3 }, () =>
          SELLER_CODE_ALPHABET.charAt(randomInt(SELLER_CODE_ALPHABET.length)),
        ).join('');
      try {
        const s = await this.prisma.seller.create({
          data: {
            name: dto.name.trim(),
            code,
            phone: blank(dto.phone),
            email: blank(dto.email)?.toLowerCase() ?? null,
            idNumber: blank(dto.idNumber),
            note: blank(dto.note),
          },
        });
        return (await this.list()).find((x) => x.id === s.id)!;
      } catch (e) {
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
      }
    }
    throw new BadRequestException('No se pudo generar un código único. Intenta de nuevo.');
  }

  async update(id: string, dto: SellerUpdateRequest): Promise<SellerDto> {
    await this.find(id);
    await this.prisma.seller.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        phone: blank(dto.phone),
        email: blank(dto.email)?.toLowerCase(),
        idNumber: blank(dto.idNumber),
        note: blank(dto.note),
        active: dto.active,
      },
    });
    return (await this.list()).find((x) => x.id === id)!;
  }

  /** Vendedor activo para un negocio nuevo, o error claro. */
  async requireActive(id: string): Promise<Seller> {
    const s = await this.find(id);
    if (!s.active) throw new BadRequestException(`${s.name} está inactivo: actívalo primero.`);
    return s;
  }

  /** Cambia a qué vendedor queda el negocio (queda registrado en el negocio). */
  async assign(
    restaurantId: string,
    dto: AssignSellerRequest,
    admin: PlatformAdminContext,
  ): Promise<void> {
    const r = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: { id: true, sellerId: true },
    });
    if (!r) throw new NotFoundException('No se encontró el negocio.');
    if (dto.sellerId) await this.requireActive(dto.sellerId);
    if (r.sellerId === dto.sellerId) return;
    await this.prisma.$transaction([
      this.prisma.restaurant.update({
        where: { id: restaurantId },
        data: { sellerId: dto.sellerId },
      }),
      this.prisma.domainEvent.create({
        data: {
          restaurantId,
          type: DomainEventType.VENDEDOR_ASIGNADO,
          payload: {
            before: r.sellerId,
            sellerId: dto.sellerId,
            adminId: admin.id,
            adminEmail: admin.email,
          },
          actorId: null,
        },
      }),
    ]);
  }

  private async find(id: string): Promise<Seller> {
    const s = await this.prisma.seller.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('No se encontró el vendedor.');
    return s;
  }
}

export function toRef(s: { id: string; name: string; code: string }) {
  return { id: s.id, name: s.name, code: s.code };
}

/** Inicio y fin (exclusivo) de un mes YYYY-MM en hora de Ecuador (UTC−5, sin horario de verano). */
export function monthRange(month: string): { from: Date; to: Date } {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const from = new Date(`${month}-01T00:00:00-05:00`);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  return { from, to: new Date(`${next}-01T00:00:00-05:00`) };
}

/**
 * Reporte de comisiones de un mes: pagos de clientes registrados en ese mes que generaron comisión,
 * agrupados por vendedor, con lo ya pagado a cada uno y lo pendiente.
 */
@Injectable()
export class CommissionsService {
  constructor(private readonly prisma: PrismaService) {}

  async report(month: string): Promise<CommissionReportDto> {
    const { from, to } = monthRange(month);
    const [payments, payouts] = await Promise.all([
      this.prisma.subscriptionPayment.findMany({
        where: {
          createdAt: { gte: from, lt: to },
          sellerId: { not: null },
          commissionCents: { gt: 0 },
        },
        orderBy: { createdAt: 'asc' },
        include: {
          restaurant: { select: { name: true } },
          seller: {
            select: { id: true, name: true, code: true, active: true, idNumber: true, phone: true },
          },
        },
      }),
      this.prisma.sellerPayout.findMany({
        where: { month },
        orderBy: { createdAt: 'asc' },
        include: {
          seller: {
            select: { id: true, name: true, code: true, active: true, idNumber: true, phone: true },
          },
        },
      }),
    ]);

    const bySeller = new Map<string, SellerCommissionDto>();
    const entry = (s: SellerCommissionDto['seller']) => {
      let e = bySeller.get(s.id);
      if (!e) {
        e = {
          seller: s,
          sales: 0,
          renewals: 0,
          totalCents: 0,
          paidCents: 0,
          pendingCents: 0,
          payouts: [],
          lines: [],
        };
        bySeller.set(s.id, e);
      }
      return e;
    };
    for (const p of payments) {
      const e = entry(p.seller!);
      const kind = p.commissionKind === 'VENTA' ? 'VENTA' : 'RENOVACION';
      if (kind === 'VENTA') e.sales++;
      else e.renewals++;
      e.totalCents += p.commissionCents;
      e.lines.push({
        paymentId: p.id,
        restaurantId: p.restaurantId,
        business: p.restaurant.name,
        plan: p.plan === 'ANUAL' ? 'ANUAL' : 'MENSUAL',
        kind,
        baseCents: p.baseCents,
        commissionCents: p.commissionCents,
        paidAt: p.createdAt.toISOString(),
      });
    }
    for (const po of payouts) {
      const e = entry(po.seller);
      e.paidCents += po.amountCents;
      e.payouts.push({
        id: po.id,
        amountCents: po.amountCents,
        reference: po.reference,
        createdAt: po.createdAt.toISOString(),
      });
    }
    const sellers = [...bySeller.values()]
      .map((e) => ({ ...e, pendingCents: Math.max(0, e.totalCents - e.paidCents) }))
      .sort((a, b) => b.totalCents - a.totalCents || a.seller.name.localeCompare(b.seller.name));
    return {
      month,
      sellers,
      totalCents: sellers.reduce((s, e) => s + e.totalCents, 0),
      pendingCents: sellers.reduce((s, e) => s + e.pendingCents, 0),
    };
  }

  /** Registra que se le pagó al vendedor lo pendiente de ese mes. */
  async pay(dto: PaySellerRequest, admin: PlatformAdminContext): Promise<CommissionReportDto> {
    const report = await this.report(dto.month);
    const e = report.sellers.find((x) => x.seller.id === dto.sellerId);
    if (!e || e.pendingCents <= 0) {
      throw new BadRequestException('No hay comisiones pendientes de ese vendedor en ese mes.');
    }
    await this.prisma.sellerPayout.create({
      data: {
        sellerId: dto.sellerId,
        month: dto.month,
        amountCents: e.pendingCents,
        reference: dto.reference?.trim() || null,
        adminEmail: admin.email,
      },
    });
    return this.report(dto.month);
  }
}

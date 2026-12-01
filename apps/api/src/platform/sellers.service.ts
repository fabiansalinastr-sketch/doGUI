import { randomInt } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  type AssignSellerRequest,
  DomainEventType,
  monthlyRecurringCents,
  SELLER_CODE_ALPHABET,
  sellerCodePrefix,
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

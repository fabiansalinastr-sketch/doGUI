import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type AuthUser,
  type DeliveryJobDto,
  type DeliveryZoneDto,
  type DeliveryZoneInput,
  type DriverDto,
  MAX_DELIVERY_ZONES,
  type StoreOrderDto,
} from '@dogui/shared';
import { type DeliveryZone } from '@prisma/client';
import { isUniqueViolation } from '../common/prisma-errors';
import { requireRestaurantId } from '../tenancy/tenant-context';
import { TenantPrismaService } from '../tenancy/tenant-prisma.service';
import { TiendaOnlineService } from '../tienda-online/tienda-online.service';

const OPEN = ['CONFIRMADO', 'LISTO', 'ENVIADO'];

/** Zonas de reparto (dueño), repartidores y la pantalla de entregas del repartidor. */
@Injectable()
export class DeliveryService {
  constructor(
    private readonly tp: TenantPrismaService,
    private readonly store: TiendaOnlineService,
  ) {}

  // ─────────────────────────── Zonas ───────────────────────────

  async zones(): Promise<DeliveryZoneDto[]> {
    const rows = await this.tp.db.deliveryZone.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return rows.map(toZone);
  }

  async createZone(dto: DeliveryZoneInput): Promise<DeliveryZoneDto> {
    if ((await this.tp.db.deliveryZone.count()) >= MAX_DELIVERY_ZONES) {
      throw new BadRequestException(`Hasta ${MAX_DELIVERY_ZONES} zonas.`);
    }
    return this.saveZone(() =>
      this.tp.db.deliveryZone.create({
        data: {
          restaurantId: requireRestaurantId(),
          name: dto.name.trim(),
          feeCents: dto.feeCents,
          active: dto.active ?? true,
          sortOrder: dto.sortOrder ?? 0,
        },
      }),
    );
  }

  async updateZone(id: string, dto: Partial<DeliveryZoneInput>): Promise<DeliveryZoneDto> {
    await this.findZone(id);
    return this.saveZone(() =>
      this.tp.db.deliveryZone.update({
        where: { id },
        data: {
          name: dto.name?.trim(),
          feeCents: dto.feeCents,
          active: dto.active,
          sortOrder: dto.sortOrder,
        },
      }),
    );
  }

  /** Los pedidos guardan una copia del nombre de la zona: borrarla no cambia su historial. */
  async removeZone(id: string): Promise<void> {
    await this.findZone(id);
    await this.tp.db.deliveryZone.delete({ where: { id } });
  }

  private async findZone(id: string): Promise<DeliveryZone> {
    const z = await this.tp.db.deliveryZone.findUnique({ where: { id } });
    if (!z) throw new NotFoundException('No se encontró la zona.');
    return z;
  }

  private async saveZone(op: () => Promise<DeliveryZone>): Promise<DeliveryZoneDto> {
    try {
      return toZone(await op());
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictException('Ya tienes una zona con ese nombre.');
      throw e;
    }
  }

  // ─────────────────────────── Repartidores ───────────────────────────

  async drivers(): Promise<DriverDto[]> {
    return this.tp.db.user.findMany({
      where: { role: 'REPARTIDOR', active: true, deletedAt: null },
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    });
  }

  /** Entregas abiertas del repartidor (el dueño ve todas las asignadas). */
  async mine(actor: AuthUser): Promise<DeliveryJobDto[]> {
    const rows = await this.tp.db.storeOrder.findMany({
      where: {
        delivery: 'ENVIO',
        status: { in: OPEN },
        ...(actor.role === 'REPARTIDOR' ? { driverId: actor.id } : { driverId: { not: null } }),
      },
      orderBy: { createdAt: 'asc' },
      take: 100,
      include: { items: true },
    });
    return rows.map((o) => ({
      kind: 'TIENDA',
      id: o.id,
      number: o.number,
      status: o.status as DeliveryJobDto['status'],
      customerName: o.customerName,
      phone: o.phone,
      address: o.address ?? '',
      reference: o.reference,
      zoneName: o.zoneName,
      notes: o.notes,
      payment: o.payment as DeliveryJobDto['payment'],
      paid: !!o.paidAt,
      totalCents: o.totalCents,
      items: o.items.map((i) => ({
        name: i.variantLabel === 'Única' ? i.productName : `${i.productName} ${i.variantLabel}`,
        quantity: i.quantity,
      })),
      createdAt: o.createdAt.toISOString(),
      departedAt: o.departedAt?.toISOString() ?? null,
    }));
  }

  /** El repartidor sale con el pedido (pasa a «En camino»). */
  async depart(id: string, actor: AuthUser): Promise<StoreOrderDto> {
    await this.ownJob(id, actor, 'CONFIRMADO');
    return this.store.advance(id, actor, { expect: 'ENVIADO' });
  }

  /** Entregado; si se pagaba al recibir y el repartidor cobró, queda pagado. */
  async deliver(id: string, collected: boolean, actor: AuthUser): Promise<StoreOrderDto> {
    const o = await this.ownJob(id, actor, 'ENVIADO');
    if (o.payment === 'AL_RECIBIR' && !o.paidAt && !collected) {
      throw new BadRequestException('Cobra el pedido antes de marcarlo entregado.');
    }
    return this.store.advance(id, actor, {
      expect: 'ENTREGADO',
      paidOnDelivery: o.payment === 'AL_RECIBIR' && collected,
    });
  }

  private async ownJob(id: string, actor: AuthUser, status: string) {
    const o = await this.tp.db.storeOrder.findUnique({ where: { id } });
    if (!o || o.delivery !== 'ENVIO') throw new NotFoundException('No se encontró la entrega.');
    if (actor.role === 'REPARTIDOR' && o.driverId !== actor.id) {
      throw new ForbiddenException('Esta entrega es de otro repartidor.');
    }
    if (o.status !== status)
      throw new ConflictException('El pedido cambió. Actualiza la pantalla.');
    return o;
  }
}

function toZone(z: DeliveryZone): DeliveryZoneDto {
  return { id: z.id, name: z.name, feeCents: z.feeCents, active: z.active, sortOrder: z.sortOrder };
}

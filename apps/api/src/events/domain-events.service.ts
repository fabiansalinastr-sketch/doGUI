import { Global, Injectable, Module } from '@nestjs/common';
import { type DomainEventType } from '@dogui/shared';
import { type Prisma } from '@prisma/client';
import { currentTenant, requireRestaurantId } from '../tenancy/tenant-context';
import { type TenantClient, TenantPrismaService } from '../tenancy/tenant-prisma.service';

type Tx = Omit<TenantClient, '$connect' | '$disconnect' | '$on' | '$transaction' | '$extends'>;

/**
 * Registro de eventos de dominio (append-only) para la futura capa de análisis.
 * Pasa `tx` cuando el evento debe guardarse en la misma transacción que el cambio.
 */
@Injectable()
export class DomainEventsService {
  constructor(private readonly tp: TenantPrismaService) {}

  async record(type: DomainEventType, payload: object, tx?: Tx): Promise<void> {
    const db = tx ?? this.tp.db;
    await db.domainEvent.create({
      data: {
        restaurantId: requireRestaurantId(),
        type,
        payload: payload as Prisma.InputJsonValue,
        actorId: currentTenant()?.userId ?? null,
      },
    });
  }
}

@Global()
@Module({ providers: [DomainEventsService], exports: [DomainEventsService] })
export class DomainEventsModule {}

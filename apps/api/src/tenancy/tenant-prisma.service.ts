import { Injectable } from '@nestjs/common';
import { type Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { scopeArgs } from './scope';
import { currentTenant, requireRestaurantId, TenantContextMissingError } from './tenant-context';

function createTenantClient(prisma: PrismaService) {
  return prisma.$extends({
    name: 'tenancy',
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const ctx = currentTenant();
          if (!ctx) throw new TenantContextMissingError(model, operation);
          return query(
            scopeArgs(model, operation, args as Record<string, unknown>, ctx.restaurantId),
          );
        },
      },
    },
  });
}

export type TenantClient = ReturnType<typeof createTenantClient>;

/**
 * Acceso a datos filtrado por el restaurante del usuario autenticado.
 * TODOS los módulos de negocio deben usar `tenantPrisma.db` (nunca PrismaService directamente).
 * Si no hay usuario en contexto, cualquier consulta falla: el aislamiento es "cerrado por defecto".
 */
@Injectable()
export class TenantPrismaService {
  readonly db: TenantClient;

  constructor(private readonly prisma: PrismaService) {
    this.db = createTenantClient(prisma);
  }

  /**
   * SQL crudo (reportes). Prisma no filtra `$queryRaw`, así que la consulta recibe el
   * restaurantId del contexto y quien la escribe DEBE usarlo en cada tabla del FROM/JOIN.
   * Falla si no hay usuario en contexto, igual que `db`.
   */
  raw<T>(build: (restaurantId: string) => Prisma.Sql): Promise<T[]> {
    const restaurantId = requireRestaurantId();
    return this.prisma.$queryRaw<T[]>(build(restaurantId));
  }
}

import { AsyncLocalStorage } from 'node:async_hooks';
import { type Role } from '@dogui/shared';

/**
 * Contexto del usuario autenticado durante una petición (o un evento de socket).
 * Se guarda en AsyncLocalStorage para que la capa de datos lo lea sin pasarlo a mano.
 */
export interface TenantContext {
  restaurantId: string;
  userId: string;
  role: Role;
  deviceId: string | null;
}

const storage = new AsyncLocalStorage<TenantContext>();

/**
 * Ejecuta `fn` con el restaurante en contexto. Las consultas de Prisma son "perezosas" (se
 * ejecutan al hacer `then`), así que si `fn` devuelve una, se encadena DENTRO del contexto;
 * de lo contrario se ejecutaría fuera y fallaría por falta de restaurante.
 */
export function runWithTenant<T>(ctx: TenantContext, fn: () => T): T {
  return storage.run(ctx, () => {
    const result = fn();
    if (result && typeof (result as { then?: unknown }).then === 'function') {
      return Promise.resolve(result) as T;
    }
    return result;
  });
}

export function currentTenant(): TenantContext | undefined {
  return storage.getStore();
}

export class TenantContextMissingError extends Error {
  constructor(model: string, operation: string) {
    super(
      `Consulta a ${model}.${operation} sin restaurante en contexto. ` +
        'Usa PrismaService (sin filtro) solo en autenticación o tareas internas.',
    );
    this.name = 'TenantContextMissingError';
  }
}

/** restaurantId del contexto actual; falla si no hay usuario autenticado. */
export function requireRestaurantId(): string {
  const ctx = storage.getStore();
  if (!ctx) throw new TenantContextMissingError('contexto', 'requireRestaurantId');
  return ctx.restaurantId;
}

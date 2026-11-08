import {
  type MenuResponse,
  type ReadyItemDto,
  type TableDto,
  type TableOverviewDto,
} from '@dogui/shared';
import { writeMenuCache } from '@/hooks/useMenu';
import { apiFetch } from '@/lib/api';
import { writeCache } from './cache';

/**
 * Precarga lo que el mesero necesita para trabajar sin conexión: menú, mesas, estado de mesas y
 * platos listos. Se llama al entrar y cada pocos minutos; si falla (sin red), no pasa nada:
 * quedan las copias anteriores.
 */
export async function warmWaiterCaches(restaurantId: string): Promise<void> {
  const jobs: Promise<unknown>[] = [
    apiFetch<MenuResponse>('/menu').then((m) => writeMenuCache(restaurantId, m)),
    apiFetch<TableDto[]>('/tables').then((t) => writeCache(restaurantId, 'tables', t)),
    apiFetch<TableOverviewDto[]>('/tables/overview').then((t) =>
      writeCache(restaurantId, 'overview', t),
    ),
    apiFetch<ReadyItemDto[]>('/ready-items').then((r) => writeCache(restaurantId, 'ready', r)),
  ];
  await Promise.allSettled(jobs);
}

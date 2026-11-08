import { type TableDto, type TableOverviewDto } from '@dogui/shared';
import { useAuth } from '@/auth/useAuth';
import { readCache } from '@/offline/cache';
import { useCachedGet } from './useCachedGet';

/**
 * Datos de una mesa (nombre, capacidad). Sin conexión, si nunca se abrió la lista de mesas
 * completa en este dispositivo, se usan los de la última vista de "Mesas" guardada.
 */
export function useTableInfo(tableId: string) {
  const restaurantId = useAuth().me?.restaurant.id ?? 'anon';
  const tablesQ = useCachedGet<TableDto[]>('/tables', 'tables');
  let table: TableDto | null = tablesQ.data?.find((t) => t.id === tableId) ?? null;
  if (!table) {
    const fromOverview = readCache<TableOverviewDto[]>(restaurantId, 'overview')?.data.find(
      (t) => t.id === tableId,
    );
    if (fromOverview) {
      table = {
        id: fromOverview.id,
        name: fromOverview.name,
        capacity: fromOverview.capacity,
        sortOrder: 0,
        active: true,
      };
    }
  }
  return {
    table,
    error: table ? null : tablesQ.error,
    reload: tablesQ.reload,
    loaded: tablesQ.loaded,
  };
}

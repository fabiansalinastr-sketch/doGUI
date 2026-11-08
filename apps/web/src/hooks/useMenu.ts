import { type MenuChangedPayload, type MenuResponse, SocketEvents } from '@dogui/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/auth/useAuth';
import { apiFetch } from '@/lib/api';
import { useSocketEvent } from '@/lib/socket';
import { errorMessage } from './useApi';

/** La copia local es por restaurante: un navegador puede usarse con más de uno. */
const cacheKey = (restaurantId: string) => `dogui.menu.${restaurantId}`;

function readCache(restaurantId: string): MenuResponse | null {
  try {
    const raw = localStorage.getItem(cacheKey(restaurantId));
    return raw ? (JSON.parse(raw) as MenuResponse) : null;
  } catch {
    return null;
  }
}

function writeCache(restaurantId: string, menu: MenuResponse): void {
  try {
    localStorage.setItem(cacheKey(restaurantId), JSON.stringify(menu));
  } catch {
    // sin almacenamiento: se usa solo en memoria
  }
}

/** Aplica un cambio de disponibilidad/archivo al menú en memoria (sin esperar a la red). */
function applyDishChange(menu: MenuResponse, change: NonNullable<MenuChangedPayload['dish']>) {
  return {
    ...menu,
    categories: menu.categories.map((c) => ({
      ...c,
      dishes: change.archived
        ? c.dishes.filter((d) => d.id !== change.id)
        : c.dishes.map((d) => (d.id === change.id ? { ...d, available: change.available } : d)),
    })),
  };
}

/**
 * Menú vigente, siempre al día: se carga de la API (con copia local para arrancar sin red) y se
 * actualiza con los avisos del socket. Un plato agotado se oculta al instante y luego se
 * recarga el menú completo para quedar consistente.
 */
export function useMenu() {
  const restaurantId = useAuth().me?.restaurant.id ?? 'anon';
  const [menu, setMenu] = useState<MenuResponse | null>(() => readCache(restaurantId));
  const [error, setError] = useState<string | null>(null);
  const reloadTimer = useRef<number | undefined>(undefined);

  const reload = useCallback(async () => {
    try {
      const m = await apiFetch<MenuResponse>('/menu');
      setMenu(m);
      writeCache(restaurantId, m);
      setError(null);
    } catch (e) {
      setError(errorMessage(e, 'No se pudo cargar el menú.'));
    }
  }, [restaurantId]);

  useEffect(() => {
    void reload();
    return () => window.clearTimeout(reloadTimer.current);
  }, [reload]);

  useSocketEvent<MenuChangedPayload>(SocketEvents.MENU_CHANGED, (payload) => {
    if (payload.dish) {
      const change = payload.dish;
      setMenu((m) => {
        if (!m) return m;
        const next = applyDishChange(m, change);
        writeCache(restaurantId, next);
        return next;
      });
    }
    // Agrupa varios cambios seguidos en una sola recarga.
    window.clearTimeout(reloadTimer.current);
    reloadTimer.current = window.setTimeout(() => void reload(), 400);
  });

  return { menu, error, reload, setMenu };
}

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/auth/useAuth';
import { apiFetch, isNetworkError } from '@/lib/api';
import { readCache, writeCache } from '@/offline/cache';
import { errorMessage } from './useApi';

/**
 * GET que guarda la última respuesta en el dispositivo. Sin conexión devuelve esa copia
 * (`fromCache`), para que el mesero siga viendo mesas y pedidos.
 */
export function useCachedGet<T>(path: string | null, cacheName: string) {
  const restaurantId = useAuth().me?.restaurant.id ?? 'anon';
  const [data, setData] = useState<T | null>(
    () => readCache<T>(restaurantId, cacheName)?.data ?? null,
  );
  const [fromCache, setFromCache] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** true cuando ya hay una respuesta (del servidor o de la copia local). */
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(async () => {
    if (path === null) return;
    try {
      const fresh = await apiFetch<T>(path);
      setLoaded(true);
      setData(fresh);
      writeCache(restaurantId, cacheName, fresh);
      setFromCache(false);
      setSavedAt(null);
      setError(null);
    } catch (e) {
      const cached = readCache<T>(restaurantId, cacheName);
      if (isNetworkError(e) && cached) {
        setData(cached.data);
        setFromCache(true);
        setSavedAt(cached.savedAt);
        setError(null);
        setLoaded(true);
      } else if (isNetworkError(e)) {
        // Sin conexión y sin copia: se trata como vacío (p. ej. mesa sin pedido conocido).
        setFromCache(true);
        setLoaded(true);
        setError(null);
      } else {
        setError(errorMessage(e));
      }
    }
  }, [path, restaurantId, cacheName]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, setData, fromCache, savedAt, error, loaded, reload };
}

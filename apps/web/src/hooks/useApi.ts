import { useCallback, useEffect, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api';

export function errorMessage(e: unknown, fallback = 'Ocurrió un error inesperado.'): string {
  if (e instanceof ApiError) {
    // Si hay detalle por campo, muestra el primero: es más útil que el mensaje genérico.
    const first = e.details ? Object.values(e.details)[0]?.[0] : undefined;
    return first ?? e.message;
  }
  return e instanceof Error ? e.message : fallback;
}

/** GET con estado de carga/error y recarga manual. */
export function useApiGet<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(path !== null);

  const reload = useCallback(async () => {
    if (path === null) return;
    setLoading(true);
    try {
      setData(await apiFetch<T>(path));
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, setData, error, loading, reload };
}

/** Ejecuta acciones (POST/PATCH/DELETE) con estado "ocupado" y mensaje de error. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async <T>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(errorMessage(e));
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);

  return { busy, error, setError, run };
}

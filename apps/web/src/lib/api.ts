import { type ApiErrorBody } from '@dogui/shared';

/** Error de la API con el mensaje (en español) que envía el servidor. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Siempre relativo: en dev lo atiende el proxy de Vite y en Docker el proxy de Caddy. */
const BASE = '/api';

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...init.headers },
    });
  } catch {
    throw new ApiError(0, 'No hay conexión con el servidor.');
  }

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ApiErrorBody | null;
    throw new ApiError(res.status, body?.message ?? 'Ocurrió un error inesperado.', body?.details);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

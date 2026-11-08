import { type ApiErrorBody } from '@dogui/shared';
import { getAccessToken, refreshAccess } from '@/auth/session';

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

export interface ApiOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  /** false en login/PIN: no envía ni renueva el token. */
  auth?: boolean;
}

async function send(path: string, opts: ApiOptions, token: string | null): Promise<Response> {
  const { body, auth: _auth, headers, ...init } = opts;
  try {
    return await fetch(`${BASE}${path}`, {
      ...init,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'No hay conexión con el servidor.');
  }
}

export async function apiFetch<T>(path: string, opts: ApiOptions = {}): Promise<T> {
  const auth = opts.auth ?? true;
  let res = await send(path, opts, auth ? await getAccessToken() : null);

  // Token vencido o revocado: se renueva una vez y se reintenta.
  if (res.status === 401 && auth && (await refreshAccess())) {
    res = await send(path, opts, await getAccessToken());
  }

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ApiErrorBody | null;
    throw new ApiError(res.status, body?.message ?? 'Ocurrió un error inesperado.', body?.details);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

import { type ApiErrorBody } from '@dogui/shared';
import { getAccessToken, refreshAccess } from '@/auth/session';
import { setServerReachable } from './network';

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

/**
 * true si el error significa "no se llegó al servidor" (sin red, tiempo agotado o el proxy no
 * encuentra la API): la operación se puede reintentar más tarde sin perder nada.
 */
export function isNetworkError(e: unknown): boolean {
  return (
    e instanceof ApiError &&
    (e.status === 0 || e.status === 502 || e.status === 503 || e.status === 504)
  );
}

/** Siempre relativo: en dev lo atiende el proxy de Vite y en Docker el proxy de Caddy. */
const BASE = '/api';
/** Con wifi malo una petición puede quedarse colgada: pasado este tiempo se da por fallida. */
const DEFAULT_TIMEOUT_MS = 12_000;

export interface ApiOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  /** false en login/PIN: no envía ni renueva el token. */
  auth?: boolean;
  timeoutMs?: number;
}

async function send(path: string, opts: ApiOptions, token: string | null): Promise<Response> {
  const { body, auth: _auth, headers, timeoutMs = DEFAULT_TIMEOUT_MS, ...init } = opts;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        // FormData (fotos): el navegador pone el tipo con su separador.
        ...(body !== undefined && !(body instanceof FormData)
          ? { 'Content-Type': 'application/json' }
          : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
    // 502-504: el proxy respondió pero la API no; para el usuario es "sin conexión".
    setServerReachable(res.status < 502 || res.status > 504);
    return res;
  } catch {
    setServerReachable(false);
    throw new ApiError(0, 'No hay conexión con el servidor.');
  } finally {
    clearTimeout(timer);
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
    if (res.status >= 502 && res.status <= 504) {
      throw new ApiError(res.status, 'No hay conexión con el servidor.');
    }
    const body = (await res.json().catch(() => null)) as ApiErrorBody | null;
    throw new ApiError(res.status, body?.message ?? 'Ocurrió un error inesperado.', body?.details);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

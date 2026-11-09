import { type PlatformAdminDto, type PlatformLoginResponse } from '@dogui/shared';
import { type ApiOptions, apiFetch, ApiError } from '@/lib/api';

/**
 * Sesión del administrador de doGui, separada de la de los restaurantes: vive solo en esta
 * pestaña (sessionStorage) y dura lo que el token (8 h). Al cerrar la pestaña hay que volver
 * a entrar, a propósito: es la cuenta con más poder del sistema.
 */
const KEY = 'dogui.plataforma';

interface Stored {
  token: string;
  expiresAt: number;
  admin: PlatformAdminDto;
}

export function readPlatformSession(): Stored | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Stored;
    return s.expiresAt > Date.now() ? s : null;
  } catch {
    return null;
  }
}

export function clearPlatformSession(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* nada que limpiar */
  }
}

export async function platformLogin(email: string, password: string): Promise<PlatformAdminDto> {
  const res = await apiFetch<PlatformLoginResponse>('/plataforma/login', {
    method: 'POST',
    auth: false,
    body: { email, password },
  });
  const stored: Stored = {
    token: res.accessToken,
    expiresAt: Date.now() + res.expiresIn * 1000,
    admin: res.admin,
  };
  try {
    sessionStorage.setItem(KEY, JSON.stringify(stored));
  } catch {
    /* sin almacenamiento: la sesión dura mientras la página esté abierta */
  }
  memory = stored;
  return res.admin;
}

let memory: Stored | null = null;

/** Petición con el token de plataforma. Si expiró, se cierra la sesión. */
export async function platformFetch<T>(path: string, opts: ApiOptions = {}): Promise<T> {
  const session = readPlatformSession() ?? memory;
  if (!session) throw new ApiError(401, 'Inicia sesión como administrador de doGui.');
  try {
    return await apiFetch<T>(`/plataforma${path}`, {
      ...opts,
      auth: false,
      headers: { ...opts.headers, Authorization: `Bearer ${session.token}` },
    });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) {
      clearPlatformSession();
      memory = null;
    }
    throw e;
  }
}

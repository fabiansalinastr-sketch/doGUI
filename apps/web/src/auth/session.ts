import { type LoginResponse } from '@dogui/shared';

/**
 * Estado de sesión fuera de React (lo usa también el cliente HTTP).
 *  - Token de acceso: solo en memoria (dura 15 min).
 *  - Refresh: en localStorage, para que la sesión sobreviva a recargas de la PWA.
 *  - Dispositivo vinculado: en localStorage (token largo que permite entrar con PIN).
 */

const K_DEVICE = 'dogui.device';
const K_REFRESH = 'dogui.refresh';

export interface DeviceInfo {
  token: string;
  deviceName: string;
  restaurantName: string;
}

let accessToken: string | null = null;
let accessExpiresAt = 0;
let refreshing: Promise<boolean> | null = null;

/** Se emite 'expired' cuando la sesión no se puede renovar (la app vuelve a PIN o login). */
export const sessionEvents = new EventTarget();

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Navegación privada o almacenamiento lleno: la sesión dura lo que dure la pestaña.
  }
}

export function getDevice(): DeviceInfo | null {
  const raw = read(K_DEVICE);
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as DeviceInfo;
    return d.token ? d : null;
  } catch {
    return null;
  }
}

export function setDevice(device: DeviceInfo | null): void {
  write(K_DEVICE, device ? JSON.stringify(device) : null);
}

export function hasRefreshToken(): boolean {
  return read(K_REFRESH) !== null;
}

export function getRefreshToken(): string | null {
  return read(K_REFRESH);
}

export function setSession(r: LoginResponse): void {
  accessToken = r.accessToken;
  // Renueva 30 s antes de que venza.
  accessExpiresAt = Date.now() + Math.max(r.expiresIn - 30, 10) * 1000;
  write(K_REFRESH, r.refreshToken);
}

export function clearSession(): void {
  accessToken = null;
  accessExpiresAt = 0;
  write(K_REFRESH, null);
}

async function doRefresh(): Promise<boolean> {
  const token = read(K_REFRESH);
  if (!token) return false;
  try {
    const res = await fetch('/api/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: token }),
    });
    if (res.ok) {
      setSession((await res.json()) as LoginResponse);
      return true;
    }
    if (res.status === 401) {
      const body = (await res.json().catch(() => null)) as { message?: string } | null;
      // Otra pestaña pudo rotar el token mientras tanto: si cambió, no es un cierre de sesión.
      if (read(K_REFRESH) !== token) return doRefresh();
      clearSession();
      if (body?.message?.includes('desvinculado')) setDevice(null);
      sessionEvents.dispatchEvent(new Event('expired'));
    }
    return false;
  } catch {
    // Sin red: se mantiene el refresh para reintentar al volver la conexión.
    return false;
  }
}

/**
 * Renueva el token de acceso. Una sola renovación a la vez por pestaña, y entre pestañas con
 * Web Locks (si existe), porque el refresh es de un solo uso.
 */
export function refreshAccess(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.locks) {
        return await navigator.locks.request('dogui-refresh', doRefresh);
      }
      return await doRefresh();
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

export async function getAccessToken(): Promise<string | null> {
  if (accessToken && Date.now() < accessExpiresAt) return accessToken;
  if (!read(K_REFRESH)) return null;
  await refreshAccess();
  return accessToken;
}

import {
  homeFor,
  type LinkDeviceResponse,
  type LoginResponse,
  type MeResponse,
} from '@dogui/shared';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { SocketEvents } from '@dogui/shared';
import { apiFetch } from '@/lib/api';
import { isOnline, onConnectivityChange } from '@/lib/network';
import { connectSocket, disconnectSocket } from '@/lib/socket';
import { startOutbox } from '@/offline/outbox';
import { warmWaiterCaches } from '@/offline/prefetch';
import { AuthContext, type AuthState, type AuthStatus as Status } from './authContext';
import {
  clearSession,
  getDevice,
  getRefreshToken,
  hasRefreshToken,
  readCachedMe,
  refreshAccess,
  sessionEvents,
  setDevice,
  setSession,
  setTabUser,
  writeCachedMe,
  type DeviceInfo,
} from './session';
import { disablePush } from '@/lib/push';
import { setSupport } from '@/lib/support';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('cargando');
  const [me, setMe] = useState<MeResponse | null>(null);
  const [device, setDeviceState] = useState<DeviceInfo | null>(() => getDevice());

  const loadMe = useCallback(async () => {
    const data = await apiFetch<MeResponse>('/auth/me');
    setMe(data);
    writeCachedMe(data);
    setStatus('autenticado');
    return data;
  }, []);

  // Al abrir la app: si hay una sesión guardada, se renueva. Sin conexión, se sigue con la
  // última sesión conocida (el refresh sigue guardado) para poder tomar pedidos igual.
  useEffect(() => {
    let alive = true;
    (async () => {
      if (hasRefreshToken()) {
        if (await refreshAccess()) {
          try {
            await loadMe();
            return;
          } catch {
            // cae a la sesión guardada o a anónimo
          }
        }
        const cached = readCachedMe();
        // Si el servidor rechazó la sesión, el refresh ya no existe: entonces no hay modo offline.
        if (alive && cached && hasRefreshToken()) {
          setTabUser(cached.user.id);
          setMe(cached);
          setStatus('autenticado');
          return;
        }
      }
      if (alive) setStatus('anonimo');
    })();
    return () => {
      alive = false;
    };
  }, [loadMe]);

  // Al volver la conexión tras abrir sin red, se confirma la sesión con el servidor.
  useEffect(() => {
    if (status !== 'autenticado') return;
    return onConnectivityChange(() => {
      if (isOnline()) void loadMe().catch(() => undefined);
    });
  }, [status, loadMe]);

  // Cola sin conexión: se sincroniza con la sesión de quien la usa (meseros y dueño). Además se
  // precarga lo necesario para seguir trabajando si se cae la conexión.
  const waiterId =
    me && ['MESERO', 'DUENO', 'SUPERVISOR'].includes(me.user.role) ? me.user.id : null;
  const restaurantId = me?.user.restaurantId ?? null;
  useEffect(() => {
    startOutbox(waiterId && restaurantId ? { userId: waiterId, restaurantId } : null);
    if (!waiterId || !restaurantId) return;
    const warm = () => {
      if (isOnline()) void warmWaiterCaches(restaurantId);
    };
    warm();
    const timer = window.setInterval(warm, 5 * 60_000);
    const off = onConnectivityChange(warm);
    return () => {
      window.clearInterval(timer);
      off();
    };
  }, [waiterId, restaurantId]);

  // Si en algún momento la sesión no se puede renovar, se vuelve a PIN/login.
  useEffect(() => {
    const onExpired = () => {
      disconnectSocket();
      writeCachedMe(null);
      setMe(null);
      setDeviceState(getDevice());
      setStatus('anonimo');
    };
    sessionEvents.addEventListener('expired', onExpired);
    return () => sessionEvents.removeEventListener('expired', onExpired);
  }, []);

  // Con sesión: conexión en tiempo real y configuración del restaurante siempre al día.
  useEffect(() => {
    if (status !== 'autenticado') return;
    const s = connectSocket();
    const onSettings = () => void loadMe().catch(() => undefined);
    s.on(SocketEvents.SETTINGS_CHANGED, onSettings);
    return () => {
      s.off(SocketEvents.SETTINGS_CHANGED, onSettings);
    };
  }, [status, loadMe]);

  const login = useCallback(
    async (email: string, password: string) => {
      const r = await apiFetch<LoginResponse>('/auth/login', {
        method: 'POST',
        body: { email, password },
        auth: false,
      });
      // Un ingreso normal deja de ser «modo soporte».
      setSupport(null);
      setSession(r);
      return loadMe();
    },
    [loadMe],
  );

  /**
   * Cambia de local: el servidor cierra el refresh actual y emite uno para el otro local. Luego
   * se recarga la app en su inicio, así el tiempo real, la cola sin conexión y lo guardado en
   * memoria arrancan limpios con el local nuevo.
   */
  const switchLocal = useCallback(async (restaurantId: string) => {
    const refreshToken = getRefreshToken();
    if (!refreshToken) throw new Error('Tu sesión terminó. Vuelve a iniciar sesión.');
    // Los avisos al celular eran del local anterior.
    await disablePush().catch(() => undefined);
    const r = await apiFetch<LoginResponse>('/auth/switch', {
      method: 'POST',
      body: { restaurantId, refreshToken },
    });
    setSession(r);
    writeCachedMe(null);
    disconnectSocket();
    const local = r.locales?.find((l) => l.id === restaurantId);
    window.location.assign(homeFor(r.user.role, local?.businessType));
  }, []);

  const pinLogin = useCallback(
    async (pin: string) => {
      const d = getDevice();
      if (!d) throw new Error('Este dispositivo no está vinculado.');
      try {
        const r = await apiFetch<LoginResponse>('/auth/pin', {
          method: 'POST',
          body: { deviceToken: d.token, pin },
          auth: false,
        });
        setSupport(null);
        setSession(r);
        return (await loadMe()).user.role;
      } catch (e) {
        if (e instanceof Error && /no está vinculado/.test(e.message)) {
          setDevice(null);
          setDeviceState(null);
        }
        throw e;
      }
    },
    [loadMe],
  );

  const logout = useCallback(async () => {
    // Antes de cerrar la sesión (hace falta para avisar al servidor): sin más avisos al celular.
    await disablePush().catch(() => undefined);
    const token = getRefreshToken();
    if (token) {
      await apiFetch('/auth/logout', {
        method: 'POST',
        body: { refreshToken: token },
        auth: false,
      }).catch(() => undefined);
    }
    clearSession();
    writeCachedMe(null);
    disconnectSocket();
    setMe(null);
    setStatus('anonimo');
  }, []);

  /** El dueño vincula este dispositivo y su sesión se cierra: desde ahora se entra con PIN. */
  const linkDevice = useCallback(
    async (name: string) => {
      const r = await apiFetch<LinkDeviceResponse>('/auth/devices', {
        method: 'POST',
        body: { name },
      });
      const info: DeviceInfo = {
        token: r.deviceToken,
        deviceName: r.device.name,
        restaurantName: r.restaurant.name,
      };
      setDevice(info);
      setDeviceState(info);
      await logout();
    },
    [logout],
  );

  const value = useMemo<AuthState>(
    () => ({ status, me, device, login, pinLogin, linkDevice, logout, switchLocal }),
    [status, me, device, login, pinLogin, linkDevice, logout, switchLocal],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

import { type LinkDeviceResponse, type LoginResponse, type MeResponse } from '@dogui/shared';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { SocketEvents } from '@dogui/shared';
import { apiFetch } from '@/lib/api';
import { connectSocket, disconnectSocket } from '@/lib/socket';
import { AuthContext, type AuthState, type AuthStatus as Status } from './authContext';
import {
  clearSession,
  getDevice,
  getRefreshToken,
  hasRefreshToken,
  refreshAccess,
  sessionEvents,
  setDevice,
  setSession,
  type DeviceInfo,
} from './session';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('cargando');
  const [me, setMe] = useState<MeResponse | null>(null);
  const [device, setDeviceState] = useState<DeviceInfo | null>(() => getDevice());

  const loadMe = useCallback(async () => {
    const data = await apiFetch<MeResponse>('/auth/me');
    setMe(data);
    setStatus('autenticado');
    return data;
  }, []);

  // Al abrir la app: si hay una sesión guardada, se renueva.
  useEffect(() => {
    let alive = true;
    (async () => {
      if (hasRefreshToken() && (await refreshAccess())) {
        try {
          await loadMe();
          return;
        } catch {
          // cae a anónimo
        }
      }
      if (alive) setStatus('anonimo');
    })();
    return () => {
      alive = false;
    };
  }, [loadMe]);

  // Si en algún momento la sesión no se puede renovar, se vuelve a PIN/login.
  useEffect(() => {
    const onExpired = () => {
      disconnectSocket();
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
      setSession(r);
      return (await loadMe()).user.role;
    },
    [loadMe],
  );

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
    const token = getRefreshToken();
    if (token) {
      await apiFetch('/auth/logout', {
        method: 'POST',
        body: { refreshToken: token },
        auth: false,
      }).catch(() => undefined);
    }
    clearSession();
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
    () => ({ status, me, device, login, pinLogin, linkDevice, logout }),
    [status, me, device, login, pinLogin, linkDevice, logout],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

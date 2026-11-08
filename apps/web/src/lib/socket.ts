import { type SocketEvent, SocketEvents } from '@dogui/shared';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { io, type Socket } from 'socket.io-client';
import { getAccessToken, refreshAccess } from '@/auth/session';

/**
 * Conexión única de Socket.IO para toda la app. Se autentica con el token de acceso vigente en
 * cada (re)conexión; si el servidor lo rechaza, renueva la sesión y reintenta una vez.
 */
let socket: Socket | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export function connectSocket(): Socket {
  if (socket) {
    if (!socket.connected) socket.connect();
    return socket;
  }
  socket = io({
    path: '/socket.io',
    transports: ['websocket', 'polling'],
    auth: (cb) => {
      void getAccessToken().then((token) => cb({ token }));
    },
  });
  socket.on('connect', notify);
  socket.on('disconnect', notify);
  socket.on(SocketEvents.AUTH_ERROR, async () => {
    if (await refreshAccess()) socket?.connect();
  });
  return socket;
}

export function disconnectSocket(): void {
  socket?.disconnect();
  socket = null;
  notify();
}

/** true si el socket está conectado (para indicadores de "en vivo"). */
export function useSocketConnected(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => socket?.connected ?? false,
  );
}

/** Suscribe un manejador a un evento del servidor mientras el componente esté montado. */
export function useSocketEvent<T>(event: SocketEvent, handler: (payload: T) => void): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const s = connectSocket();
    const fn = (payload: T) => ref.current(payload);
    s.on(event, fn);
    return () => {
      s.off(event, fn);
    };
  }, [event]);
}

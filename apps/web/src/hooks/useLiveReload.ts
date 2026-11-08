import { type SocketEvent } from '@dogui/shared';
import { useEffect, useRef } from 'react';
import { connectSocket } from '@/lib/socket';

/**
 * Llama a `reload` cuando llega cualquiera de los eventos indicados (agrupando ráfagas), al
 * reconectar el socket y al volver a la pestaña, para no quedarse con datos viejos.
 */
export function useLiveReload(
  events: readonly SocketEvent[],
  reload: () => unknown,
  delayMs = 250,
) {
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  const key = events.join('|');

  useEffect(() => {
    let timer: number | undefined;
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void reloadRef.current(), delayMs);
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') schedule();
    };

    const socket = connectSocket();
    const names = key.split('|');
    names.forEach((e) => socket.on(e, schedule));
    socket.io.on('reconnect', schedule);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', schedule);
    return () => {
      names.forEach((e) => socket.off(e, schedule));
      socket.io.off('reconnect', schedule);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', schedule);
      window.clearTimeout(timer);
    };
  }, [key, delayMs]);
}

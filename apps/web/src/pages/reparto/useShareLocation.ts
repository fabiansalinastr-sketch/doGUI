import { type LocationAck, LOCATION_SEND_MS } from '@dogui/shared';
import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { geoErrorMessage } from '@/lib/geo';

export type ShareState =
  | { kind: 'apagado' }
  | { kind: 'buscando' }
  | { kind: 'compartiendo'; at: number; accuracy: number | null }
  | { kind: 'error'; message: string };

/**
 * Mientras el repartidor lleva pedidos en camino, envía su ubicación cada pocos segundos y
 * mantiene la pantalla encendida (el navegador deja de enviar si el celular se bloquea). Al
 * terminar las entregas deja de pedir la ubicación.
 */
export function useShareLocation(active: boolean): ShareState {
  const [state, setState] = useState<ShareState>({ kind: 'apagado' });
  const lastSent = useRef(0);
  const sending = useRef(false);

  useEffect(() => {
    if (!active) {
      setState({ kind: 'apagado' });
      return;
    }
    if (!('geolocation' in navigator)) {
      setState({ kind: 'error', message: 'Este navegador no permite compartir la ubicación.' });
      return;
    }
    setState({ kind: 'buscando' });
    lastSent.current = 0;

    const watch = navigator.geolocation.watchPosition(
      (p) => {
        const now = Date.now();
        if (sending.current || now - lastSent.current < LOCATION_SEND_MS) return;
        sending.current = true;
        lastSent.current = now;
        const c = p.coords;
        apiFetch<LocationAck>('/delivery/location', {
          method: 'POST',
          body: {
            lat: Number(c.latitude.toFixed(6)),
            lng: Number(c.longitude.toFixed(6)),
            accuracy: Number.isFinite(c.accuracy) ? Math.round(c.accuracy) : null,
            heading:
              c.heading !== null && Number.isFinite(c.heading) ? Math.round(c.heading) : null,
            speed: c.speed !== null && Number.isFinite(c.speed) ? Number(c.speed.toFixed(1)) : null,
          },
        })
          .then((ack) =>
            setState(
              ack.sharing
                ? { kind: 'compartiendo', at: now, accuracy: Math.round(c.accuracy) }
                : { kind: 'apagado' },
            ),
          )
          .catch(() => {
            // Sin señal: se reintenta con la siguiente lectura.
            lastSent.current = 0;
          })
          .finally(() => {
            sending.current = false;
          });
      },
      (e) => setState({ kind: 'error', message: geoErrorMessage(e) }),
      { enableHighAccuracy: true, maximumAge: 5_000, timeout: 30_000 },
    );

    // Pantalla encendida mientras reparte (se vuelve a pedir al regresar a la app).
    let lock: WakeLockSentinel | null = null;
    const keepAwake = async () => {
      try {
        if ('wakeLock' in navigator && document.visibilityState === 'visible') {
          lock = await navigator.wakeLock.request('screen');
        }
      } catch {
        /* sin permiso o batería baja: sigue funcionando sin bloquear la pantalla */
      }
    };
    void keepAwake();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void keepAwake();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      navigator.geolocation.clearWatch(watch);
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release().catch(() => undefined);
    };
  }, [active]);

  return state;
}

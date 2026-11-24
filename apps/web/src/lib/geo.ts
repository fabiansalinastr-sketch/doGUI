import { type GeoPoint } from '@dogui/shared';

/** Mensaje claro según por qué falló la ubicación del celular. */
export function geoErrorMessage(e: GeolocationPositionError | Error): string {
  if ('code' in e) {
    if (e.code === e.PERMISSION_DENIED) {
      return 'El celular no dio permiso de ubicación. Actívalo en el candado de la barra de direcciones (o en Ajustes → Ubicación) y vuelve a intentar.';
    }
    if (e.code === e.POSITION_UNAVAILABLE) return 'No se pudo saber la ubicación. Activa el GPS.';
    if (e.code === e.TIMEOUT)
      return 'La ubicación tardó demasiado. Intenta de nuevo al aire libre.';
  }
  return 'No se pudo obtener la ubicación.';
}

/** Ubicación actual una sola vez (para «usar mi ubicación» al pedir). */
export function currentPosition(): Promise<GeoPoint & { accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('Este navegador no permite compartir la ubicación.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) =>
        resolve({
          lat: Number(p.coords.latitude.toFixed(6)),
          lng: Number(p.coords.longitude.toFixed(6)),
          accuracy: Math.round(p.coords.accuracy),
        }),
      reject,
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 30_000 },
    );
  });
}

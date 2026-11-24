import { LOCATION_STALE_MS, type GeoPoint, type LiveLocationDto, validPoint } from '@dogui/shared';
import { type TenantClient } from '../tenancy/tenant-prisma.service';

/** Punto de entrega guardado (solo si es un punto válido). */
export function destinationOf(o: {
  destLat: number | null;
  destLng: number | null;
}): GeoPoint | null {
  return o.destLat !== null && o.destLng !== null ? { lat: o.destLat, lng: o.destLng } : null;
}

/** Punto que compartió el cliente: solo para envíos y si las coordenadas tienen sentido. */
export function destinationInput(
  delivery: string,
  lat: number | null | undefined,
  lng: number | null | undefined,
): { destLat: number | null; destLng: number | null } {
  return delivery === 'ENVIO' && validPoint(lat, lng)
    ? { destLat: lat!, destLng: lng! }
    : { destLat: null, destLng: null };
}

/**
 * Dónde va el repartidor, para el enlace del cliente: solo con el pedido en camino y si la
 * ubicación es reciente (si el celular dejó de enviar hace rato, no se muestra una vieja).
 */
export async function liveLocationFor(
  db: TenantClient,
  status: string,
  driverId: string | null,
): Promise<LiveLocationDto | null> {
  if (status !== 'ENVIADO' || !driverId) return null;
  const l = await db.driverLocation.findUnique({ where: { userId: driverId } });
  if (!l || Date.now() - l.updatedAt.getTime() > LOCATION_STALE_MS) return null;
  return {
    lat: l.lat,
    lng: l.lng,
    accuracy: l.accuracy,
    heading: l.heading,
    updatedAt: l.updatedAt.toISOString(),
  };
}

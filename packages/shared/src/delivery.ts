/**
 * Delivery (tiendas y restaurantes): zonas con su costo de envío y la pantalla del repartidor.
 */

/** Zona de reparto tal como la configura el dueño. */
export interface DeliveryZoneDto {
  id: string;
  name: string;
  feeCents: number;
  active: boolean;
  sortOrder: number;
}

/** Lo que ve el cliente al elegir dónde le llevan el pedido. */
export interface PublicDeliveryZone {
  id: string;
  name: string;
  feeCents: number;
}

export interface DeliveryZoneInput {
  name: string;
  feeCents: number;
  active?: boolean;
  sortOrder?: number;
}

export const MAX_DELIVERY_ZONES = 40;

/** Costo del envío: el de la zona (o el precio fijo), gratis si la compra llega al monto. */
export function deliveryFee(
  subtotalCents: number,
  baseFeeCents: number,
  freeFromCents: number | null,
): number {
  if (freeFromCents !== null && freeFromCents > 0 && subtotalCents >= freeFromCents) return 0;
  return baseFeeCents;
}

/** Compra mínima para envío: cuánto falta (0 = ya alcanza). */
export function deliveryMissingCents(subtotalCents: number, minCents: number): number {
  return Math.max(0, minCents - subtotalCents);
}

// ─────────────────────────── Ubicación (mapa en vivo) ───────────────────────────

export interface GeoPoint {
  lat: number;
  lng: number;
}

/** Última ubicación del repartidor que ve el cliente en el enlace de su pedido. */
export interface LiveLocationDto extends GeoPoint {
  /** Precisión en metros y rumbo en grados (si el celular los da). */
  accuracy: number | null;
  heading: number | null;
  updatedAt: string;
}

export interface DriverLocationInput extends GeoPoint {
  accuracy?: number | null;
  heading?: number | null;
  speed?: number | null;
}

/** Respuesta al enviar la ubicación: false = no tiene pedidos en camino (deja de enviar). */
export interface LocationAck {
  sharing: boolean;
}

/** Cada cuánto envía el repartidor su ubicación y cuándo deja de mostrarse por vieja. */
export const LOCATION_SEND_MS = 10_000;
export const LOCATION_STALE_MS = 15 * 60_000;

export function validPoint(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

/** Distancia aproximada en metros entre dos puntos (fórmula del haversine). */
export function distanceMeters(a: GeoPoint, b: GeoPoint): number {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Cómo llegar: al punto exacto si el cliente lo compartió; si no, buscando la dirección. */
export function directionsUrl(dest: GeoPoint | null, address: string): string {
  return dest
    ? `https://www.google.com/maps/dir/?api=1&destination=${dest.lat},${dest.lng}`
    : mapsUrl(address);
}

/** Enlace para abrir la dirección en el mapa del celular (Google Maps o la app que tenga). */
export function mapsUrl(address: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

/** Solo el primer nombre del repartidor: es lo que ve el cliente. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? '';
}

export interface DriverDto {
  id: string;
  name: string;
}

/** Una entrega en la pantalla del repartidor. */
export interface DeliveryJobDto {
  /** Pedido de la tienda online o del restaurante (carta online). */
  kind: 'TIENDA' | 'RESTAURANTE';
  id: string;
  number: number;
  /** Por salir (CONFIRMADO/LISTO en tienda, ACEPTADO en restaurante) · ENVIADO (en camino). */
  status: 'CONFIRMADO' | 'LISTO' | 'ACEPTADO' | 'ENVIADO';
  /** Restaurante: la cocina ya terminó (null en tienda). */
  kitchenReady: boolean | null;
  customerName: string;
  phone: string;
  address: string;
  reference: string | null;
  /** Punto exacto que compartió el cliente (si lo hizo). */
  destination: GeoPoint | null;
  zoneName: string | null;
  notes: string | null;
  payment: 'TRANSFERENCIA' | 'AL_RECIBIR';
  paid: boolean;
  /** Restaurante: el repartidor ya cobró (falta registrarlo en caja). */
  collected: boolean;
  totalCents: number;
  items: { name: string; quantity: number }[];
  createdAt: string;
  departedAt: string | null;
}

/** Resumen para la pestaña Delivery: cómo va el reparto ahora. */
export interface DeliveryOverviewDto {
  /** Pedidos online abiertos y con «Envío a domicilio» activado (si no, no hay a quién repartir). */
  onlineEnabled: boolean;
  envioEnabled: boolean;
  /** Pedidos con envío confirmados sin repartidor asignado. */
  unassigned: number;
  /** Pedidos con envío esperando que la tienda o el restaurante los confirme/acepte. */
  toConfirm: number;
  onRoad: number;
  deliveredToday: number;
  /** Cobrado por los repartidores y aún no registrado en caja. */
  pendingCashCents: number;
  drivers: {
    id: string;
    name: string;
    /** Asignados, todavía en el local. */
    waiting: number;
    onRoad: number;
    deliveredToday: number;
    pendingCashCents: number;
    /** Hace cuántos segundos envió su ubicación (null = no la está compartiendo). */
    locationAgeSec: number | null;
  }[];
}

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

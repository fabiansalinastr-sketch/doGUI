import { type GeoPoint, type LiveLocationDto, type PublicDeliveryZone } from './delivery';
import { type OnlinePauseDto, type OnlineStatus, type WeekHours } from './onlineHours';

/**
 * Tienda online: el catálogo que ve el cliente por el QR de la tienda y sus pedidos.
 */

export const StoreOrderStatus = {
  NUEVO: 'NUEVO',
  CONFIRMADO: 'CONFIRMADO',
  LISTO: 'LISTO',
  ENVIADO: 'ENVIADO',
  ENTREGADO: 'ENTREGADO',
  CANCELADO: 'CANCELADO',
} as const;
export type StoreOrderStatus = (typeof StoreOrderStatus)[keyof typeof StoreOrderStatus];

export const STORE_ORDER_STATUS_LABELS: Record<StoreOrderStatus, string> = {
  NUEVO: 'Nuevo',
  CONFIRMADO: 'Confirmado',
  LISTO: 'Listo para retirar',
  ENVIADO: 'En camino',
  ENTREGADO: 'Entregado',
  CANCELADO: 'Cancelado',
};

export type StoreDelivery = 'RETIRO' | 'ENVIO';
export type StorePayment = 'TRANSFERENCIA' | 'AL_RECIBIR';

/** Siguiente paso de un pedido según cómo se entrega (lo usa la tienda para avanzar). */
export function nextStoreOrderStatus(
  status: StoreOrderStatus,
  delivery: StoreDelivery,
): StoreOrderStatus | null {
  if (status === 'NUEVO') return 'CONFIRMADO';
  if (status === 'CONFIRMADO') return delivery === 'ENVIO' ? 'ENVIADO' : 'LISTO';
  if (status === 'LISTO' || status === 'ENVIADO') return 'ENTREGADO';
  return null;
}

/** Máximo de prendas por pedido web (para frenar pedidos absurdos). */
export const MAX_STORE_ORDER_UNITS = 60;
/** Pedidos nuevos (sin confirmar) que puede tener abiertos un mismo celular. */
export const MAX_PENDING_STORE_ORDERS = 3;

// ─────────────────────────── Catálogo público ───────────────────────────

export interface PublicVariantDto {
  id: string;
  size: string;
  color: string;
  priceCents: number;
  /** Hay stock para venderla. */
  available: boolean;
  /** Quedan pocas (1 o 2): «¡Últimas!». */
  few: boolean;
}

export interface PublicProductDto {
  id: string;
  name: string;
  brand: string | null;
  description: string | null;
  photoUrl: string | null;
  /** Más fotos para la ficha, después de la principal. */
  extraPhotos: string[];
  categoryId: string | null;
  priceCents: number;
  /** Precio más bajo y más alto entre sus variantes (si tienen precios distintos). */
  minPriceCents: number;
  maxPriceCents: number;
  sizes: string[];
  colors: string[];
  variants: PublicVariantDto[];
}

export interface PublicStoreDto {
  slug: string;
  name: string;
  logoUrl: string | null;
  /** Estilo de la carta QR elegido en Ajustes (la tienda online usa el mismo). */
  style: string;
  color: string | null;
  address: string | null;
  phone: string | null;
  whatsapp: string | null;
  retiro: boolean;
  envio: boolean;
  /** Precio fijo del envío (se usa si la tienda no tiene zonas). */
  envioCents: number;
  /** Zonas de reparto: si hay, el cliente elige la suya y paga su costo. */
  zones: PublicDeliveryZone[];
  /** Compra mínima para envío (0 = sin mínimo). */
  envioMinCents: number;
  /** Envío gratis desde este monto (null = nunca). */
  envioGratisDesdeCents: number | null;
  /** ¿Recibe pedidos ahora? (horario y pausa) */
  status: OnlineStatus;
  /** Horario semanal (null = siempre) y tiempo estimado de entrega («35–45 min»). */
  hours: WeekHours | null;
  eta: string | null;
  /** Datos para transferir (se muestran al elegir transferencia). */
  pagoInfo: string | null;
  /** El cliente puede apartar (paga al retirar) y cuántos días se guardan las prendas. */
  apartar: boolean;
  apartarDias: number;
  categories: { id: string; name: string }[];
  products: PublicProductDto[];
}

export interface StoreOrderItemInput {
  variantId: string;
  quantity: number;
}

export interface CreateStoreOrderRequest {
  clientId: string;
  /** El cliente aceptó el aviso de privacidad (el servidor lo exige). */
  privacyAccepted: boolean;
  items: StoreOrderItemInput[];
  delivery: StoreDelivery;
  payment: StorePayment;
  customerName: string;
  phone: string;
  email?: string | null;
  address?: string | null;
  /** Referencia para encontrar la casa (color de la puerta, junto a…). */
  reference?: string | null;
  /** Zona de reparto (obligatoria para envío si la tienda tiene zonas). */
  zoneId?: string | null;
  /** Ubicación que compartió el cliente para el envío (opcional). */
  lat?: number | null;
  lng?: number | null;
  notes?: string | null;
}

/** Lo que ve el cliente de su pedido (por el enlace privado). */
export interface PublicStoreOrderDto {
  number: number;
  trackingToken: string;
  status: StoreOrderStatus;
  delivery: StoreDelivery;
  payment: StorePayment;
  customerName: string;
  items: { productName: string; variantLabel: string; quantity: number; unitPriceCents: number }[];
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
  paid: boolean;
  /** Cuándo subió el cliente la foto del comprobante de transferencia (null = aún no). */
  proofAt: string | null;
  cancelReason: string | null;
  zoneName: string | null;
  /** Primer nombre del repartidor asignado. */
  driverName: string | null;
  /** Punto de entrega que compartió el cliente. */
  destination: GeoPoint | null;
  /** Dónde va el repartidor (solo mientras el pedido va en camino). */
  driverLocation: LiveLocationDto | null;
  createdAt: string;
  store: {
    name: string;
    slug: string;
    style: string;
    color: string | null;
    whatsapp: string | null;
    address: string | null;
    pagoInfo: string | null;
  };
}

// ─────────────────────────── Gestión (tienda) ───────────────────────────

export interface StoreOrderDto {
  id: string;
  number: number;
  status: StoreOrderStatus;
  delivery: StoreDelivery;
  payment: StorePayment;
  customerName: string;
  phone: string;
  email: string | null;
  address: string | null;
  notes: string | null;
  items: {
    variantId: string;
    productName: string;
    variantLabel: string;
    quantity: number;
    unitPriceCents: number;
    /** Stock actual de esa prenda (para saber si alcanza antes de confirmar). */
    stock: number;
  }[];
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
  paid: boolean;
  /** El repartidor cobró al entregar: falta registrarlo en caja. */
  collected: boolean;
  /** Foto del comprobante que subió el cliente (privada: se abre con sesión de caja). */
  proofMediaId: string | null;
  proofAt: string | null;
  /** Venta con la que se cobró en caja. */
  saleId: string | null;
  saleNumber: string | null;
  /** Lo que se cobrará en caja (prendas y envío, con IVA si se suma aparte). */
  chargeTotalCents: number;
  cancelReason: string | null;
  handledByName: string | null;
  zoneName: string | null;
  reference: string | null;
  driverId: string | null;
  driverName: string | null;
  departedAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoreOnlineSettingsDto {
  slug: string;
  online: boolean;
  retiro: boolean;
  envio: boolean;
  envioCents: number;
  envioMinCents: number;
  envioGratisDesdeCents: number | null;
  whatsapp: string | null;
  pagoInfo: string | null;
  /** Apartar desde la tienda online y días que se guardan las prendas. */
  apartar: boolean;
  apartarDias: number;
  hours: WeekHours | null;
  etaMin: number | null;
  etaMax: number | null;
  pause: OnlinePauseDto;
}

/** Resumen para el personal: si está abierta, pedidos nuevos y en curso, y la pausa. */
export interface OnlineOrdersSummaryDto {
  enabled: boolean;
  nuevos: number;
  abiertos: number;
  pause: OnlinePauseDto;
  /** Tienda: apartados pedidos desde la tienda online que esperan confirmación. */
  apartados?: number;
}

/** Normaliza un celular de Ecuador para WhatsApp: «0991234567» → «593991234567». */
export function whatsappNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const d = raw.replace(/\D/g, '');
  if (/^09\d{8}$/.test(d)) return `593${d.slice(1)}`;
  if (/^5939\d{8}$/.test(d)) return d;
  return null;
}

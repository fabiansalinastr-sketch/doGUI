/**
 * Pedidos online del restaurante (domicilio y retiro): el cliente pide desde la carta online
 * (/pedir/<slug>); al aceptarlo pasa a cocina como un pedido «Para llevar».
 */
import { type CartaDishDto, type CartaGameDto, type CartaRequestItem } from './carta';
import { type GeoPoint, type LiveLocationDto, type PublicDeliveryZone } from './delivery';
import { type OnlineStatus, type WeekHours } from './onlineHours';
import { type OnlineOrdersSummaryDto } from './tiendaOnline';
import { type StoreDelivery, type StorePayment } from './tiendaOnline';

export const WebOrderStatus = {
  NUEVO: 'NUEVO',
  ACEPTADO: 'ACEPTADO',
  ENVIADO: 'ENVIADO',
  ENTREGADO: 'ENTREGADO',
  CANCELADO: 'CANCELADO',
} as const;
export type WebOrderStatus = (typeof WebOrderStatus)[keyof typeof WebOrderStatus];

/** Etapa que ven el cliente y el personal (incluye si la cocina ya terminó). */
export type WebOrderStage =
  'RECIBIDO' | 'PREPARANDO' | 'LISTO' | 'EN_CAMINO' | 'ENTREGADO' | 'CANCELADO';

export const WEB_ORDER_STAGE_LABELS: Record<WebOrderStage, string> = {
  RECIBIDO: 'Recibido, esperando confirmación',
  PREPARANDO: 'En preparación',
  LISTO: 'Listo',
  EN_CAMINO: 'En camino',
  ENTREGADO: 'Entregado',
  CANCELADO: 'Cancelado',
};

export function webOrderStage(status: WebOrderStatus, kitchenReady: boolean): WebOrderStage {
  if (status === 'NUEVO') return 'RECIBIDO';
  if (status === 'CANCELADO') return 'CANCELADO';
  if (status === 'ENTREGADO') return 'ENTREGADO';
  if (status === 'ENVIADO') return 'EN_CAMINO';
  return kitchenReady ? 'LISTO' : 'PREPARANDO';
}

/** Siguiente paso que da el personal. */
export function nextWebOrderStatus(
  status: WebOrderStatus,
  delivery: StoreDelivery,
): WebOrderStatus | null {
  if (status === 'NUEVO') return 'ACEPTADO';
  if (status === 'ACEPTADO') return delivery === 'ENVIO' ? 'ENVIADO' : 'ENTREGADO';
  if (status === 'ENVIADO') return 'ENTREGADO';
  return null;
}

/** Pedidos sin aceptar que puede tener abiertos un mismo celular. */
export const MAX_PENDING_WEB_ORDERS = 3;

// ─────────────────────────── Cliente ───────────────────────────

export interface PublicMenuDto {
  slug: string;
  restaurantName: string;
  address: string | null;
  whatsapp: string | null;
  allowNotes: boolean;
  style: string;
  color: string | null;
  logoUrl: string | null;
  pricesIncludeIva: boolean;
  serviceRateBp: number;
  categories: { id: string; name: string; dishes: CartaDishDto[] }[];
  retiro: boolean;
  envio: boolean;
  envioCents: number;
  zones: PublicDeliveryZone[];
  envioMinCents: number;
  envioGratisDesdeCents: number | null;
  pagoInfo: string | null;
  status: OnlineStatus;
  hours: WeekHours | null;
  eta: string | null;
}

export interface CreateWebOrderRequest {
  clientId: string;
  /** El cliente aceptó el aviso de privacidad (el servidor lo exige). */
  privacyAccepted: boolean;
  items: CartaRequestItem[];
  delivery: StoreDelivery;
  payment: StorePayment;
  customerName: string;
  phone: string;
  address?: string | null;
  reference?: string | null;
  zoneId?: string | null;
  /** Ubicación que compartió el cliente para el envío (opcional). */
  lat?: number | null;
  lng?: number | null;
  notes?: string | null;
}

export interface WebOrderLineDto {
  dishName: string;
  quantity: number;
  options: string | null;
  notes: string | null;
  unitPriceCents: number;
}

export interface PublicWebOrderDto {
  number: number;
  trackingToken: string;
  stage: WebOrderStage;
  delivery: StoreDelivery;
  payment: StorePayment;
  customerName: string;
  items: WebOrderLineDto[];
  subtotalCents: number;
  shippingCents: number;
  /** Total a pagar (con IVA y servicio si el restaurante los suma). */
  totalCents: number;
  paid: boolean;
  /** Cuándo subió el cliente la foto del comprobante de transferencia (null = aún no). */
  proofAt: string | null;
  cancelReason: string | null;
  zoneName: string | null;
  driverName: string | null;
  destination: GeoPoint | null;
  /** Dónde va el repartidor (solo mientras el pedido va en camino). */
  driverLocation: LiveLocationDto | null;
  createdAt: string;
  restaurant: {
    name: string;
    slug: string;
    whatsapp: string | null;
    address: string | null;
    pagoInfo: string | null;
  };
  /** Juego «Juega mientras esperas» (null si el restaurante lo apagó). */
  game: CartaGameDto | null;
}

// ─────────────────────────── Personal ───────────────────────────

export interface WebOrderDto {
  id: string;
  number: number;
  status: WebOrderStatus;
  stage: WebOrderStage;
  delivery: StoreDelivery;
  payment: StorePayment;
  customerName: string;
  phone: string;
  address: string | null;
  reference: string | null;
  zoneName: string | null;
  notes: string | null;
  items: WebOrderLineDto[];
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
  /** Pedido en cocina/caja (al aceptarlo). */
  orderNumber: number | null;
  tableName: string | null;
  /** Cobrado en caja (la cuenta del pedido está cerrada). */
  paid: boolean;
  /** El repartidor cobró al entregar: falta registrarlo en caja. */
  collected: boolean;
  /** Foto del comprobante que subió el cliente (privada: se abre con sesión de caja). */
  proofMediaId: string | null;
  proofAt: string | null;
  driverId: string | null;
  driverName: string | null;
  cancelReason: string | null;
  createdAt: string;
  departedAt: string | null;
  deliveredAt: string | null;
}

/** Igual que el de la tienda: abierta, nuevos, en curso y pausa. */
export type WebOrdersSummaryDto = OnlineOrdersSummaryDto;

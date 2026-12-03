import { type ItemStatus } from './enums';
import { type DishOptionGroup } from './options';

/**
 * Carta QR: el cliente escanea el código de su mesa, mira la carta y puede pedir, llamar al
 * mozo o pedir la cuenta. Sus pedidos llegan como solicitudes que el mesero confirma antes de
 * que vayan a cocina.
 */

export const TableKind = { MESA: 'MESA', LLEVAR: 'LLEVAR' } as const;
export type TableKind = (typeof TableKind)[keyof typeof TableKind];

export const QrMode = { APAGADA: 'APAGADA', VER: 'VER', PEDIR: 'PEDIR' } as const;
export type QrMode = (typeof QrMode)[keyof typeof QrMode];

export const QR_MODE_LABELS: Record<QrMode, string> = {
  APAGADA: 'Apagada (el QR no abre la carta)',
  VER: 'Solo ver la carta y llamar al mozo',
  PEDIR: 'Ver, pedir y llamar al mozo',
};

export const TableRequestKind = { PEDIDO: 'PEDIDO', MOZO: 'MOZO', CUENTA: 'CUENTA' } as const;
export type TableRequestKind = (typeof TableRequestKind)[keyof typeof TableRequestKind];

export const TableRequestStatus = {
  PENDIENTE: 'PENDIENTE',
  CONFIRMADA: 'CONFIRMADA',
  RECHAZADA: 'RECHAZADA',
  ATENDIDA: 'ATENDIDA',
} as const;
export type TableRequestStatus = (typeof TableRequestStatus)[keyof typeof TableRequestStatus];

/** Máximo de unidades en un pedido desde la carta y de pedidos sin confirmar por mesa. */
export const MAX_CARTA_UNITS = 30;
export const MAX_PENDING_CARTA_ORDERS = 3;

/** Lo que ve el cliente de su pedido. */
export type CustomerStage =
  'RECIBIDO' | 'CONFIRMADO' | 'PREPARANDO' | 'EN_CAMINO' | 'ENTREGADO' | 'RECHAZADO' | 'CANCELADO';

export const CUSTOMER_STAGE_STEPS = [
  'RECIBIDO',
  'CONFIRMADO',
  'PREPARANDO',
  'EN_CAMINO',
  'ENTREGADO',
] as const;

export const CUSTOMER_STAGE_LABELS: Record<CustomerStage, string> = {
  RECIBIDO: 'Pedido recibido',
  CONFIRMADO: 'Confirmado por el mesero',
  PREPARANDO: 'En preparación',
  EN_CAMINO: 'Listo, va en camino',
  ENTREGADO: 'Entregado',
  RECHAZADO: 'No se pudo tomar',
  CANCELADO: 'Cancelado',
};

/**
 * Etapa del pedido para el cliente a partir de la solicitud y el estado de sus platos.
 * Sin platos vigentes (todos cancelados) → CANCELADO.
 */
export function customerStage(
  status: TableRequestStatus,
  itemStatuses: readonly ItemStatus[],
): CustomerStage {
  if (status === 'PENDIENTE') return 'RECIBIDO';
  if (status === 'RECHAZADA') return 'RECHAZADO';
  const live = itemStatuses.filter((s) => s !== 'CANCELADO');
  if (live.length === 0) return itemStatuses.length === 0 ? 'CONFIRMADO' : 'CANCELADO';
  if (live.every((s) => s === 'ENTREGADO')) return 'ENTREGADO';
  if (live.every((s) => s === 'LISTO' || s === 'ENTREGADO')) return 'EN_CAMINO';
  if (live.some((s) => s !== 'PENDIENTE')) return 'PREPARANDO';
  return 'CONFIRMADO';
}

// ─────────────────────────── Contratos: cliente ───────────────────────────

export interface CartaDishDto {
  id: string;
  name: string;
  description: string;
  /** Ingredientes del plato (se muestran en letra pequeña). */
  ingredients: string[];
  priceCents: number;
  photoUrl: string | null;
  available: boolean;
  quickNotes: string[];
  optionGroups: DishOptionGroup[];
}

export interface CartaDto {
  restaurantName: string;
  tableName: string;
  mode: QrMode;
  /** El cliente puede escribir indicaciones libres para la cocina (lo decide el dueño). */
  allowNotes: boolean;
  /** Estilo visual elegido por el restaurante, su color y su logo. */
  style: string;
  color: string | null;
  logoUrl: string | null;
  /** Si es false, al precio se le suma el IVA al cobrar. */
  pricesIncludeIva: boolean;
  serviceRateBp: number;
  categories: { id: string; name: string; dishes: CartaDishDto[] }[];
  /** Si el restaurante muestra el juego «Juega mientras esperas». */
  game: boolean;
}

/**
 * Juego de memoria para la espera: fotos de los platos (pueden ser menos de las necesarias; el
 * juego completa con dibujos) y el estilo de la carta para pintarlo con los colores del negocio.
 */
export interface CartaGameDto {
  photos: string[];
  style: string;
  color: string | null;
  logoUrl: string | null;
}

export interface CartaRequestItem {
  dishId: string;
  quantity: number;
  notes?: string | null;
  optionIds?: string[];
}

export interface CreateCartaRequest {
  clientId: string;
  deviceKey: string;
  kind: TableRequestKind;
  items?: CartaRequestItem[];
  guestName?: string | null;
}

export interface CartaRequestDto {
  id: string;
  kind: TableRequestKind;
  status: TableRequestStatus;
  /** Solo pedidos. */
  stage: CustomerStage | null;
  createdAt: string;
  items: { dishName: string; quantity: number; notes: string | null; options: string | null }[];
  totalCents: number;
  rejectReason: string | null;
}

// ─────────────────────────── Contratos: personal ───────────────────────────

export interface TableRequestDto {
  id: string;
  kind: TableRequestKind;
  status: TableRequestStatus;
  tableId: string;
  tableName: string;
  createdAt: string;
  guestName: string | null;
  items: {
    dishId: string;
    dishName: string;
    quantity: number;
    notes: string | null;
    options: string | null;
    unitPriceCents: number;
    available: boolean;
  }[];
  totalCents: number;
}

export interface RejectTableRequest {
  reason?: string;
}

/** Mesa interna asignada a un pedido para llevar. */
export interface TakeawayResponse {
  tableId: string;
  tableName: string;
}

/** QR de una mesa (para imprimir los carteles). */
export interface TableQrDto {
  tableId: string;
  tableName: string;
  token: string;
  /** Dirección completa que abre la carta, o null si el servidor no conoce su IP. */
  url: string | null;
}

export interface TableQrListDto {
  /** Base pública (https://<IP>) si el servidor la conoce; si no, la web usa su propia dirección. */
  publicUrl: string | null;
  tables: TableQrDto[];
}

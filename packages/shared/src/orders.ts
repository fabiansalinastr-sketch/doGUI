import { type BillTotals } from './billing';
import { type ItemStatus, type OrderStatus, type TableStatus } from './enums';

/** Contratos de pedidos, rondas, ítems y estado de mesas. */

export const MAX_ITEMS_PER_ROUND = 50;
export const MAX_QUANTITY = 50;
export const MAX_NOTES_LENGTH = 140;

/** Notas rápidas sugeridas al mesero (además del texto libre). */
export const QUICK_NOTES = [
  'Sin cebolla',
  'Sin ají',
  'Sin sal',
  'Término medio',
  'Bien cocido',
  'Para llevar',
] as const;

export interface NewItemInput {
  /** UUID generado en el dispositivo (idempotencia offline). */
  clientId: string;
  dishId: string;
  quantity: number;
  notes?: string | null;
}

export interface CreateOrderRequest {
  clientId: string;
  /** clientId de la primera ronda. */
  roundClientId: string;
  tableId: string;
  guests?: number | null;
  items: NewItemInput[];
}

export interface AddRoundRequest {
  clientId: string;
  items: NewItemInput[];
}

export interface OrderItemDto {
  id: string;
  clientId: string;
  roundId: string;
  roundNumber: number;
  dishId: string;
  dishName: string;
  stationId: string;
  stationName: string;
  unitPriceCents: number;
  quantity: number;
  notes: string | null;
  status: ItemStatus;
  createdAt: string;
  preparingAt: string | null;
  readyAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  cancelledByName: string | null;
}

export interface OrderRoundDto {
  id: string;
  number: number;
  sentAt: string;
  sentByName: string;
}

export interface OrderDto {
  id: string;
  clientId: string;
  number: number;
  tableId: string;
  tableName: string;
  waiterId: string;
  waiterName: string;
  status: OrderStatus;
  guests: number | null;
  openedAt: string;
  billRequestedAt: string | null;
  closedAt: string | null;
  rounds: OrderRoundDto[];
  items: OrderItemDto[];
  /** Totales provisionales con la configuración actual (los cancelados no se cobran). */
  totals: BillTotals;
}

export interface TableOrderSummary {
  id: string;
  number: number;
  status: OrderStatus;
  waiterId: string;
  waiterName: string;
  guests: number | null;
  openedAt: string;
  billRequestedAt: string | null;
  counts: Record<'PENDIENTE' | 'EN_PREPARACION' | 'LISTO' | 'ENTREGADO', number>;
  totalCents: number;
}

export interface TableOverviewDto {
  id: string;
  name: string;
  capacity: number;
  status: TableStatus;
  order: TableOrderSummary | null;
}

/** Aviso a una estación: la parte de una ronda que le toca preparar. */
export interface KdsTicketPayload {
  orderId: string;
  orderNumber: number;
  tableName: string;
  waiterName: string;
  roundId: string;
  roundNumber: number;
  stationId: string;
  sentAt: string;
  items: {
    id: string;
    dishName: string;
    quantity: number;
    notes: string | null;
    status: ItemStatus;
  }[];
}

export interface KdsItemCancelledPayload {
  orderId: string;
  roundId: string;
  stationId: string;
  itemId: string;
  dishName: string;
  quantity: number;
  reason: string;
}

export interface OrderUpdatedPayload {
  orderId: string;
  tableId: string;
  /** Mesa anterior cuando el pedido se movió. */
  fromTableId?: string;
}

/**
 * Divide los ítems de una ronda por estación, conservando el orden en que se pidieron y el orden
 * de aparición de las estaciones. Cada grupo es lo que verá esa estación en su pantalla.
 */
export function splitByStation<T extends { stationId: string }>(
  items: readonly T[],
): { stationId: string; items: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const list = groups.get(item.stationId);
    if (list) list.push(item);
    else groups.set(item.stationId, [item]);
  }
  return [...groups.entries()].map(([stationId, list]) => ({ stationId, items: list }));
}

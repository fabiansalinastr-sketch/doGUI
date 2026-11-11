import { type ItemStatus } from './enums';

/** Pantalla de cocina (KDS) y avisos al mesero. */

/** Segundos durante los que se puede deshacer un toque en la pantalla de cocina. */
export const UNDO_WINDOW_SECONDS = 15;

export type KdsTargetStatus = 'EN_PREPARACION' | 'LISTO';

/** Desde qué estados se puede llegar a cada estado en cocina. */
const KDS_FROM: Record<KdsTargetStatus, readonly ItemStatus[]> = {
  EN_PREPARACION: ['PENDIENTE'],
  // "Listo" directo desde pendiente: platos rápidos (bebidas) no necesitan pasar por preparación.
  LISTO: ['PENDIENTE', 'EN_PREPARACION'],
};

export function canKdsTransition(from: ItemStatus, to: KdsTargetStatus): boolean {
  return KDS_FROM[to].includes(from);
}

export interface KdsItemDto {
  id: string;
  dishName: string;
  quantity: number;
  notes: string | null;
  options: string | null;
  status: ItemStatus;
  createdAt: string;
  preparingAt: string | null;
  readyAt: string | null;
  cancelReason: string | null;
}

/** Tarjeta del KDS: la parte de una ronda que le toca a una estación. */
export interface KdsTicketDto {
  key: string;
  orderId: string;
  orderNumber: number;
  tableName: string;
  guestName: string | null;
  waiterName: string;
  roundId: string;
  roundNumber: number;
  stationId: string;
  sentAt: string;
  items: KdsItemDto[];
}

export interface KdsStatusRequest {
  itemIds: string[];
  status: KdsTargetStatus;
}

/** Un cambio aplicado; el cliente lo guarda para poder deshacerlo. */
export interface KdsChange {
  itemId: string;
  from: ItemStatus;
  to: ItemStatus;
}

export interface KdsStatusResponse {
  changes: KdsChange[];
}

export interface KdsUndoRequest {
  changes: KdsChange[];
}

/** Aviso al mesero que tomó el pedido: platos listos para llevar. */
export interface WaiterItemReadyPayload {
  orderId: string;
  orderNumber: number;
  tableId: string;
  tableName: string;
  stationName: string;
  items: { id: string; dishName: string; quantity: number }[];
}

export interface WaiterReadyUndonePayload {
  orderId: string;
  itemIds: string[];
}

/** Platos listos esperando ser llevados a la mesa (vista del mesero). */
export interface ReadyItemDto {
  id: string;
  orderId: string;
  orderNumber: number;
  tableId: string;
  tableName: string;
  waiterId: string;
  dishName: string;
  quantity: number;
  notes: string | null;
  options: string | null;
  stationName: string;
  readyAt: string;
}

export interface DeliverRequest {
  itemIds: string[];
}

/** Agrupa los ítems listos por mesa, en el orden en que fueron quedando listos. */
export function groupReadyByTable(items: readonly ReadyItemDto[]) {
  const sorted = [...items].sort((a, b) => a.readyAt.localeCompare(b.readyAt));
  const groups = new Map<string, { tableId: string; tableName: string; items: ReadyItemDto[] }>();
  for (const i of sorted) {
    const g = groups.get(i.tableId) ?? { tableId: i.tableId, tableName: i.tableName, items: [] };
    g.items.push(i);
    groups.set(i.tableId, g);
  }
  return [...groups.values()];
}

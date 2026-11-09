import { type AddRoundRequest, type CreateOrderRequest } from '@dogui/shared';

/**
 * Operaciones del mesero guardadas en el dispositivo hasta poder enviarlas. Sin conexión se
 * permite: abrir mesa (primera ronda), agregar rondas, marcar platos entregados y poner el
 * nombre de la mesa. Lo demás
 * (cancelar, mover, pedir cuenta, caja) requiere conexión.
 */
export type OutboxStatus = 'pendiente' | 'error';

interface Base {
  id: string;
  restaurantId: string;
  /** Quién la hizo: solo se envía con la sesión de esa misma persona. */
  userId: string;
  userName: string;
  tableId: string;
  tableName: string;
  createdAt: string;
  attempts: number;
  status: OutboxStatus;
  /** Motivo del último rechazo del servidor (en español). */
  error?: string;
  /** Resumen legible de lo enviado, para mostrarlo en pantalla. */
  lines: { name: string; quantity: number; notes: string | null }[];
}

export interface CreateOrderEntry extends Base {
  kind: 'createOrder';
  body: CreateOrderRequest;
}

export interface AddRoundEntry extends Base {
  kind: 'addRound';
  /** Pedido ya existente en el servidor… */
  orderId?: string;
  /** …o creado también sin conexión (se resuelve al sincronizar). */
  orderClientId?: string;
  body: AddRoundRequest;
}

export interface DeliverEntry extends Base {
  kind: 'deliver';
  itemIds: string[];
}

/** A nombre de quién está la mesa (cambio hecho sin conexión). */
export interface GuestNameEntry extends Base {
  kind: 'guestName';
  orderId?: string;
  orderClientId?: string;
  guestName: string | null;
}

export type OutboxEntry = CreateOrderEntry | AddRoundEntry | DeliverEntry | GuestNameEntry;

export const OUTBOX_KIND_LABELS: Record<OutboxEntry['kind'], string> = {
  createOrder: 'Pedido nuevo',
  addRound: 'Más platos',
  deliver: 'Entrega',
  guestName: 'Nombre de la mesa',
};

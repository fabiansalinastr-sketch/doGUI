/**
 * Eventos de Socket.IO (servidor → cliente). Las acciones van siempre por REST; el socket
 * solo avisa de cambios para que las pantallas se actualicen sin recargar.
 */
export const SocketEvents = {
  /** Algo del menú cambió (plato, categoría o estación). */
  MENU_CHANGED: 'menu.changed',
  TABLES_CHANGED: 'tables.changed',
  SETTINGS_CHANGED: 'settings.changed',
  /** Un pedido cambió (creado, ronda nueva, cancelación, movido, cuenta pedida, cerrado). */
  ORDER_UPDATED: 'order.updated',
  /** A una estación: llegó una parte de ronda para preparar. */
  KDS_TICKET_NEW: 'kds.ticketNew',
  /** A una estación: se canceló un ítem que tenía en pantalla. */
  KDS_ITEM_CANCELLED: 'kds.itemCancelled',
  /** A una estación: cambió el estado de ítems (otra pantalla de la misma estación o deshacer). */
  KDS_ITEMS_UPDATED: 'kds.itemsUpdated',
  /** Al mesero que tomó el pedido: hay platos listos para llevar. */
  WAITER_ITEM_READY: 'waiter.itemReady',
  /** Al mesero: cocina deshizo un "listo" (el aviso anterior ya no vale). */
  WAITER_READY_UNDONE: 'waiter.readyUndone',
  /** A caja y dueño: se abrió o cerró la caja. */
  CASH_UPDATED: 'cash.sessionUpdated',
  /** A caja y dueño: se cobró una cuenta (para el panel en vivo). */
  BILL_PAID: 'bill.paid',
  /** Al personal: llegó, se confirmó o se atendió una solicitud de la carta QR. */
  TABLE_REQUESTS_CHANGED: 'tableRequests.changed',
  /** A la tienda: llegó o cambió un pedido de la tienda online. */
  STORE_ORDERS_CHANGED: 'storeOrders.changed',
  /** Apartados: uno nuevo desde la tienda online o uno confirmado/rechazado. */
  LAYAWAYS_CHANGED: 'layaways.changed',
  /** Al restaurante: llegó o cambió un pedido de la carta online (domicilio o retiro). */
  WEB_ORDERS_CHANGED: 'webOrders.changed',
  /** El servidor rechazó la conexión (token inválido o vencido). */
  AUTH_ERROR: 'auth.error',
} as const;

/** Mensajes cliente → servidor (con acuse de recibo). */
export const SocketCommands = {
  /** La pantalla de cocina se suscribe a una estación: { stationId } → { ok, message? }. */
  STATION_JOIN: 'station.join',
} as const;

export interface SocketAck {
  ok: boolean;
  message?: string;
}
export type SocketEvent = (typeof SocketEvents)[keyof typeof SocketEvents];

export interface MenuChangedPayload {
  /** Presente cuando el cambio es de disponibilidad de un plato: permite ocultarlo al instante. */
  dish?: { id: string; available: boolean; archived: boolean };
}

export interface AuthErrorPayload {
  message: string;
}

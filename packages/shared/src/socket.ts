/**
 * Eventos de Socket.IO (servidor → cliente). Las acciones van siempre por REST; el socket
 * solo avisa de cambios para que las pantallas se actualicen sin recargar.
 */
export const SocketEvents = {
  /** Algo del menú cambió (plato, categoría o estación). */
  MENU_CHANGED: 'menu.changed',
  TABLES_CHANGED: 'tables.changed',
  SETTINGS_CHANGED: 'settings.changed',
  /** El servidor rechazó la conexión (token inválido o vencido). */
  AUTH_ERROR: 'auth.error',
} as const;
export type SocketEvent = (typeof SocketEvents)[keyof typeof SocketEvents];

export interface MenuChangedPayload {
  /** Presente cuando el cambio es de disponibilidad de un plato: permite ocultarlo al instante. */
  dish?: { id: string; available: boolean; archived: boolean };
}

export interface AuthErrorPayload {
  message: string;
}

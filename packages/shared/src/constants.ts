export const APP_NAME = 'Dogui';
export const CURRENCY = 'USD';
export const LOCALE = 'es-EC';
export const TIMEZONE = 'America/Guayaquil';

/** Valores por defecto de la configuración de un restaurante. */
export const DEFAULT_SETTINGS = {
  /** IVA en puntos básicos: 1500 = 15 %. */
  ivaRateBp: 1500,
  pricesIncludeIva: true,
  serviceEnabled: true,
  /** Cargo por servicio en puntos básicos: 1000 = 10 %. */
  serviceRateBp: 1000,
  kitchenAlertMinutes: 15,
  /** Límite para emitir a "Consumidor final", en centavos. */
  consumidorFinalLimitCents: 5000,
} as const;

/** Nombres de las salas de Socket.IO. Centralizados para que API y web no diverjan. */
export const Rooms = {
  restaurant: (restaurantId: string) => `restaurant:${restaurantId}`,
  owner: (restaurantId: string) => `restaurant:${restaurantId}:dueno`,
  cashier: (restaurantId: string) => `restaurant:${restaurantId}:caja`,
  station: (stationId: string) => `station:${stationId}`,
  waiter: (userId: string) => `waiter:${userId}`,
} as const;

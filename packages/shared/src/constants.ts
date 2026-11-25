export const APP_NAME = 'doGui';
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
  /** Volver al PIN tras estos minutos sin uso en dispositivos compartidos (0 = nunca). */
  autoLockMinutes: 10,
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

/** Correo de privacidad que se muestra en el aviso público. Complétalo con el tuyo. */
export const PRIVACY_CONTACT_EMAIL = 'doguidev@gmail.com';

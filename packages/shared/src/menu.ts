/** Contratos del menú, estaciones, mesas y configuración del restaurante. */

export interface StationDto {
  id: string;
  name: string;
  sortOrder: number;
  active: boolean;
  /** Platos (no archivados) asignados a la estación. */
  dishCount: number;
}

export interface CategoryDto {
  id: string;
  name: string;
  sortOrder: number;
  active: boolean;
  dishCount: number;
}

export interface DishDto {
  id: string;
  categoryId: string;
  stationId: string;
  /** Estaciones adicionales donde también se prepara (cada una lo ve en su pantalla). */
  extraStationIds: string[];
  name: string;
  description: string;
  ingredients: string[];
  /** Opciones rápidas de este plato para el mesero. */
  quickNotes: string[];
  priceCents: number;
  photoUrl: string | null;
  available: boolean;
  sortOrder: number;
  archivedAt: string | null;
}

export interface MenuCategory {
  id: string;
  name: string;
  sortOrder: number;
  /** Platos no archivados, disponibles o no (la app del mesero oculta los no disponibles). */
  dishes: DishDto[];
}

/** Menú para meseros y cocina: solo categorías activas y platos no archivados. */
export interface MenuResponse {
  categories: MenuCategory[];
  stations: StationDto[];
}

export interface TableDto {
  id: string;
  name: string;
  capacity: number;
  sortOrder: number;
  active: boolean;
}

export interface RestaurantSettingsDto {
  name: string;
  legalName: string | null;
  ruc: string | null;
  address: string | null;
  phone: string | null;
  ivaRateBp: number;
  pricesIncludeIva: boolean;
  serviceEnabled: boolean;
  serviceRateBp: number;
  kitchenAlertMinutes: number;
  autoLockMinutes: number;
  consumidorFinalLimitCents: number;
}

export interface ReorderRequest {
  ids: string[];
}

export const MAX_PRICE_CENTS = 100_000_00;

export interface MediaUploadResponse {
  id: string;
  /** Ruta relativa para usar como foto del plato: /api/media/<id>. */
  url: string;
}

/** Foto subida a doGui (ruta relativa) o un enlace https externo. */
export const UPLOADED_PHOTO_RE = /^\/api\/media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Platos más pedidos del restaurante (últimos 30 días), del más pedido al menos. */
export interface PopularDishesResponse {
  dishIds: string[];
}

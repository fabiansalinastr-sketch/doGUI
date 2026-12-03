import { type DishOptionGroup } from './options';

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
  /** Grupos de opciones (guarnición obligatoria, extras con precio…). */
  optionGroups: DishOptionGroup[];
  priceCents: number;
  /** Tarifa de IVA propia (puntos básicos) o null = la general del restaurante. */
  ivaRateBp: number | null;
  photoUrl: string | null;
  available: boolean;
  sortOrder: number;
  archivedAt: string | null;
  /** Eliminado con historial de ventas: oculto (se puede recuperar). */
  deletedAt: string | null;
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
  /** Cobrar el servicio también en pedidos para llevar y a domicilio. */
  serviceOnTakeaway: boolean;
  serviceRateBp: number;
  kitchenAlertMinutes: number;
  autoLockMinutes: number;
  consumidorFinalLimitCents: number;
  /** Carta QR de las mesas: APAGADA | VER | PEDIR. */
  qrMode: 'APAGADA' | 'VER' | 'PEDIR';
  /** Carta QR: el cliente puede escribir indicaciones libres (apagado por defecto). */
  cartaNotes: boolean;
  /** Juego de memoria «Juega mientras esperas» en la carta QR y el seguimiento online. */
  cartaGame: boolean;
  /** Carta QR: estilo, color de la marca (#rrggbb) y logo. */
  cartaStyle: string;
  cartaColor: string | null;
  logoUrl: string | null;
  /** Pantallas del personal: estilo y si usan el color de la marca (cartaColor). */
  appTheme: string;
  appBrand: boolean;
  taxRegime: TaxRegime;
  keepsAccounting: boolean;
  specialTaxpayer: string | null;
  mainAddress: string | null;
}

export const TaxRegime = {
  GENERAL: 'GENERAL',
  RIMPE_EMPRENDEDOR: 'RIMPE_EMPRENDEDOR',
  RIMPE_NEGOCIO_POPULAR: 'RIMPE_NEGOCIO_POPULAR',
} as const;
export type TaxRegime = (typeof TaxRegime)[keyof typeof TaxRegime];

export const TAX_REGIME_LABELS: Record<TaxRegime, string> = {
  GENERAL: 'Régimen general',
  RIMPE_EMPRENDEDOR: 'RIMPE – Emprendedor',
  RIMPE_NEGOCIO_POPULAR: 'RIMPE – Negocio popular',
};

/** Leyenda que el comprobante debe llevar según el régimen (vacía en el régimen general). */
export const TAX_REGIME_LEGENDS: Record<TaxRegime, string> = {
  GENERAL: '',
  RIMPE_EMPRENDEDOR: 'CONTRIBUYENTE RÉGIMEN RIMPE',
  RIMPE_NEGOCIO_POPULAR: 'CONTRIBUYENTE NEGOCIO POPULAR - RÉGIMEN RIMPE',
};

/** Tarifas de IVA que se pueden asignar a un plato (además de la general del restaurante). */
export const DISH_IVA_RATES_BP = [0, 500, 1500] as const;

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
export const UPLOADED_PHOTO_RE =
  /^\/api\/media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Platos más pedidos del restaurante (últimos 30 días), del más pedido al menos. */
export interface PopularDishesResponse {
  dishIds: string[];
}

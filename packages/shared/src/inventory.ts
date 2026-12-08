/**
 * Tienda: productos con variantes (talla × color), stock y kardex.
 */

export const BusinessType = {
  RESTAURANTE: 'RESTAURANTE',
  TIENDA: 'TIENDA',
} as const;
export type BusinessType = (typeof BusinessType)[keyof typeof BusinessType];

export const BUSINESS_TYPE_LABELS: Record<BusinessType, string> = {
  RESTAURANTE: 'Restaurante',
  TIENDA: 'Tienda',
};

/** Tallas sugeridas al crear un producto (el dueño puede escribir otras). */
export const SIZE_PRESETS: { label: string; sizes: string[] }[] = [
  { label: 'Letras', sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL'] },
  { label: 'Pantalón', sizes: ['28', '30', '32', '34', '36', '38'] },
  { label: 'Calzado', sizes: ['35', '36', '37', '38', '39', '40', '41', '42'] },
  { label: 'Niños', sizes: ['2', '4', '6', '8', '10', '12', '14'] },
  { label: 'Talla única', sizes: [] },
];

/** Límites para que un producto no genere miles de combinaciones por error. */
export const MAX_SIZES = 20;
export const MAX_COLORS = 20;
export const MAX_AXIS_LABEL = 24;
/** Fotos de un producto además de la principal (la ficha de la tienda online muestra hasta 6). */
export const MAX_PRODUCT_EXTRA_PHOTOS = 5;

export const StockMoveKind = {
  ENTRADA: 'ENTRADA',
  AJUSTE: 'AJUSTE',
  VENTA: 'VENTA',
  DEVOLUCION: 'DEVOLUCION',
} as const;
export type StockMoveKind = (typeof StockMoveKind)[keyof typeof StockMoveKind];

export const STOCK_MOVE_LABELS: Record<StockMoveKind, string> = {
  ENTRADA: 'Entrada',
  AJUSTE: 'Ajuste',
  VENTA: 'Venta',
  DEVOLUCION: 'Devolución',
};

// ─────────────────────────── Códigos de barras ───────────────────────────

/** Dígito verificador EAN-13 de los 12 primeros dígitos. */
export function ean13CheckDigit(first12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10;
}

export function isValidEan13(code: string): boolean {
  return /^\d{13}$/.test(code) && ean13CheckDigit(code.slice(0, 12)) === Number(code[12]);
}

/**
 * Código interno de la tienda: EAN-13 que empieza en «20» (rango reservado para uso interno de
 * cada comercio, no choca con códigos de fábrica) + un número correlativo de 10 dígitos.
 */
export function internalBarcode(seq: number): string {
  if (!Number.isInteger(seq) || seq < 1 || seq > 9_999_999_999) {
    throw new Error('Número de código fuera de rango.');
  }
  const first12 = `20${String(seq).padStart(10, '0')}`;
  return first12 + ean13CheckDigit(first12);
}

/** Código que escribe o escanea el dueño (de fábrica): dígitos y letras, sin espacios. */
export const BARCODE_RE = /^[0-9A-Za-z-]{4,32}$/;

/** Normaliza los nombres de talla o color: sin espacios extra, sin repetidos (sin importar mayúsculas). */
export function cleanAxis(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const v = raw.trim().replace(/\s+/g, ' ');
    const key = v.toLowerCase();
    if (!v || seen.has(key)) continue;
    seen.add(key);
    out.push(v);
  }
  return out;
}

/** Combinaciones talla × color de un producto ([""] cuando no tiene ese eje). */
export function variantCombos(
  sizes: string[],
  colors: string[],
): { size: string; color: string }[] {
  const s = sizes.length ? sizes : [''];
  const c = colors.length ? colors : [''];
  return s.flatMap((size) => c.map((color) => ({ size, color })));
}

/** «M · Negro», «M», «Negro» o «Única» para mostrar una variante. */
export function variantLabel(v: { size: string; color: string }): string {
  return [v.size, v.color].filter(Boolean).join(' · ') || 'Única';
}

/** Nuevo costo promedio ponderado al recibir `qty` unidades a `unitCost`. */
export function weightedCost(stock: number, cost: number, qty: number, unitCost: number): number {
  const base = Math.max(stock, 0);
  if (base + qty <= 0) return unitCost;
  return Math.round((base * cost + qty * unitCost) / (base + qty));
}

// ─────────────────────────── DTOs ───────────────────────────

export interface ProductVariantDto {
  id: string;
  size: string;
  color: string;
  barcode: string;
  /** Precio efectivo (el propio o el del producto). */
  priceCents: number;
  ownPriceCents: number | null;
  stock: number;
  costCents: number;
  minStock: number;
  active: boolean;
}

export interface ProductDto {
  id: string;
  name: string;
  description: string | null;
  brand: string | null;
  photoUrl: string | null;
  /** Más fotos, en orden, después de la principal. */
  extraPhotos: string[];
  categoryId: string | null;
  categoryName: string | null;
  priceCents: number;
  ivaRateBp: number | null;
  sizes: string[];
  colors: string[];
  archived: boolean;
  /** Se muestra en la tienda online. */
  online: boolean;
  /** Unidades en stock de todas las variantes activas. */
  totalStock: number;
  /** Variantes activas con stock en o bajo su mínimo. */
  lowStock: number;
  variants: ProductVariantDto[];
}

export interface ProductInput {
  name: string;
  description?: string | null;
  brand?: string | null;
  photoUrl?: string | null;
  extraPhotos?: string[];
  categoryId?: string | null;
  priceCents: number;
  ivaRateBp?: number | null;
  online?: boolean;
  sizes: string[];
  colors: string[];
}

export interface VariantPatch {
  barcode?: string;
  priceCents?: number | null;
  minStock?: number;
  active?: boolean;
}

export interface StockEntryLine {
  variantId: string;
  quantity: number;
  unitCostCents: number;
}

export interface StockEntryInput {
  note?: string | null;
  lines: StockEntryLine[];
}

export interface StockAdjustInput {
  variantId: string;
  /** Stock contado o correcto. */
  newStock: number;
  note: string;
}

export interface StockMoveDto {
  id: string;
  kind: StockMoveKind;
  quantity: number;
  unitCostCents: number | null;
  stockAfter: number;
  costAfter: number;
  note: string | null;
  byName: string;
  createdAt: string;
}

export interface KardexDto {
  productName: string;
  variant: ProductVariantDto;
  moves: StockMoveDto[];
}

/** Variante encontrada por su código (escaneo). */
export interface BarcodeLookupDto {
  productId: string;
  productName: string;
  photoUrl: string | null;
  variant: ProductVariantDto;
}

export interface InventorySummaryDto {
  products: number;
  units: number;
  /** Valor del inventario al costo promedio. */
  valueCostCents: number;
  /** Valor del inventario a precio de venta. */
  valueSaleCents: number;
  lowStock: {
    productId: string;
    productName: string;
    variantId: string;
    label: string;
    stock: number;
    minStock: number;
  }[];
}

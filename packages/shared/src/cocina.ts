/**
 * Inventario de cocina (fase 1): ingredientes con costo, receta de cada plato y costo por plato.
 * Cantidades en la unidad base (gramos, mililitros o unidades); costos en centavos por unidad
 * base, con fracciones (0,45 ¢ por gramo = $4,50 el kilo).
 */

export const INGREDIENT_UNITS = ['G', 'ML', 'UNIDAD'] as const;
export type IngredientUnit = (typeof INGREDIENT_UNITS)[number];

/** Unidad grande para mostrar y cargar precios (kilo, litro, unidad). */
export const UNIT_INFO: Record<
  IngredientUnit,
  { base: string; big: string; factor: number; label: string }
> = {
  G: { base: 'g', big: 'kg', factor: 1000, label: 'Peso (kg / g)' },
  ML: { base: 'ml', big: 'l', factor: 1000, label: 'Volumen (l / ml)' },
  UNIDAD: { base: 'unidad', big: 'unidad', factor: 1, label: 'Unidades' },
};

const nf = (n: number, max = 2) =>
  n.toLocaleString('es-EC', { maximumFractionDigits: max, minimumFractionDigits: 0 });

/** «250 g», «1,5 kg», «2 unidades», «0,5 unidad». */
export function formatQty(quantity: number, unit: IngredientUnit): string {
  const u = UNIT_INFO[unit];
  if (unit === 'UNIDAD') {
    return `${nf(quantity)} ${quantity === 1 || quantity < 1 ? 'unidad' : 'unidades'}`;
  }
  return Math.abs(quantity) >= u.factor
    ? `${nf(quantity / u.factor, 3)} ${u.big}`
    : `${nf(quantity, 1)} ${u.base}`;
}

/** Costo (centavos, con fracción) de una cantidad. */
export const costOf = (quantity: number, unitCost: number): number => quantity * unitCost;

/** Precio sin IVA de un plato (los precios del menú pueden incluirlo). */
export function netPriceCents(priceCents: number, ivaRateBp: number, includesIva: boolean): number {
  return includesIva ? (priceCents * 10_000) / (10_000 + ivaRateBp) : priceCents;
}

/** Semáforo del costo de comida (% del precio sin IVA que se va en ingredientes). */
export function foodCostLevel(pct: number): 'BIEN' | 'ATENCION' | 'ALTO' {
  if (pct <= 35) return 'BIEN';
  if (pct <= 45) return 'ATENCION';
  return 'ALTO';
}

export interface IngredientDto {
  id: string;
  name: string;
  unit: IngredientUnit;
  /** Centavos por unidad base. */
  unitCost: number;
  /** Platos cuya receta lo usa. */
  usedIn: number;
  lastPurchaseAt: string | null;
  /** Existencia en la unidad base (puede ser negativa). */
  stock: number;
  /** Mínimo para el aviso de faltante (null = sin aviso). */
  minStock: number | null;
  /** Está en o bajo el mínimo. */
  low: boolean;
}

export interface IngredientRequest {
  name: string;
  unit: IngredientUnit;
  /** Precio por kilo, litro o unidad, en centavos. */
  costPerBigUnitCents?: number;
}

export interface RecipeItemDto {
  ingredientId: string;
  name: string;
  unit: IngredientUnit;
  quantity: number;
  costCents: number;
}

export interface DishCostDto {
  dishId: string;
  name: string;
  categoryName: string;
  priceCents: number;
  netPriceCents: number;
  /** null si el plato aún no tiene receta. */
  costCents: number | null;
  marginCents: number | null;
  /** % del precio sin IVA que cuestan los ingredientes. */
  foodCostPct: number | null;
  /** Porciones vendidas en los últimos 30 días. */
  soldLast30: number;
  recipe: RecipeItemDto[];
}

export interface RecipeRequest {
  items: { ingredientId: string; quantity: number }[];
}

export interface IngredientPurchaseRequest {
  ingredientId: string;
  /** En la unidad base del ingrediente. */
  quantity: number;
  totalCents: number;
  supplier?: string;
}

export interface IngredientPurchaseDto {
  id: string;
  ingredientId: string;
  ingredientName: string;
  unit: IngredientUnit;
  quantity: number;
  totalCents: number;
  supplier: string | null;
  createdAt: string;
  createdByName: string;
}

export interface IngredientPurchasesDto {
  purchases: IngredientPurchaseDto[];
  /** Total comprado en el mes en curso. */
  monthTotalCents: number;
}

export interface KitchenSettingsDto {
  /** Descontar los ingredientes de la receta al enviar platos a cocina. */
  stockEnabled: boolean;
  /** Ingredientes en o bajo su mínimo. */
  lowCount: number;
}

export type IngredientMovementType = 'COMPRA' | 'VENTA' | 'DEVOLUCION' | 'AJUSTE';

export const MOVEMENT_LABEL: Record<IngredientMovementType, string> = {
  COMPRA: 'Compra',
  VENTA: 'Venta',
  DEVOLUCION: 'Plato cancelado',
  AJUSTE: 'Ajuste',
};

export interface IngredientMovementDto {
  id: string;
  type: IngredientMovementType;
  /** Con signo: + entra, − sale. */
  quantity: number;
  note: string | null;
  /** Plato que lo consumió (ventas y devoluciones). */
  dishName: string | null;
  byName: string | null;
  createdAt: string;
}

export interface StockAdjustRequest {
  /** Existencia real contada, en la unidad base. */
  stock: number;
  note?: string;
}

/**
 * Enums de dominio compartidos. Se definen como objetos `as const` (y no como `enum` de TS)
 * para que funcionen igual en la API (CommonJS) y en la web (ESM) y coincidan 1:1 con los
 * enums de Prisma.
 */

export const Role = {
  DUENO: 'DUENO',
  MESERO: 'MESERO',
  COCINA: 'COCINA',
  CAJERO: 'CAJERO',
  SUPERVISOR: 'SUPERVISOR',
  REPARTIDOR: 'REPARTIDOR',
  VENDEDOR: 'VENDEDOR',
} as const;
export type Role = (typeof Role)[keyof typeof Role];

export const ROLE_LABELS: Record<Role, string> = {
  DUENO: 'Dueño',
  MESERO: 'Mesero',
  COCINA: 'Cocina',
  CAJERO: 'Cajero',
  SUPERVISOR: 'Supervisor',
  REPARTIDOR: 'Repartidor',
  VENDEDOR: 'Vendedor',
};

/**
 * ¿Puede este rol usar una pantalla o acción pensada para `allowed`? El dueño puede todo; el
 * supervisor, todo lo de meseros y cocina (pero no caja, menú ni administración).
 */
export function roleAllowed(role: Role, allowed: readonly Role[]): boolean {
  if (role === 'DUENO' || allowed.includes(role)) return true;
  return role === 'SUPERVISOR' && (allowed.includes('MESERO') || allowed.includes('COCINA'));
}

export const TableStatus = {
  LIBRE: 'LIBRE',
  OCUPADA: 'OCUPADA',
  POR_COBRAR: 'POR_COBRAR',
} as const;
export type TableStatus = (typeof TableStatus)[keyof typeof TableStatus];

export const OrderStatus = {
  ABIERTO: 'ABIERTO',
  POR_COBRAR: 'POR_COBRAR',
  CERRADO: 'CERRADO',
} as const;
export type OrderStatus = (typeof OrderStatus)[keyof typeof OrderStatus];

export const ItemStatus = {
  PENDIENTE: 'PENDIENTE',
  EN_PREPARACION: 'EN_PREPARACION',
  LISTO: 'LISTO',
  ENTREGADO: 'ENTREGADO',
  CANCELADO: 'CANCELADO',
} as const;
export type ItemStatus = (typeof ItemStatus)[keyof typeof ItemStatus];

export const ITEM_STATUS_LABELS: Record<ItemStatus, string> = {
  PENDIENTE: 'Pendiente',
  EN_PREPARACION: 'En preparación',
  LISTO: 'Listo',
  ENTREGADO: 'Entregado',
  CANCELADO: 'Cancelado',
};

export const PayMethod = {
  EFECTIVO: 'EFECTIVO',
  TARJETA: 'TARJETA',
  TRANSFERENCIA: 'TRANSFERENCIA',
} as const;
export type PayMethod = (typeof PayMethod)[keyof typeof PayMethod];

export const PAY_METHOD_LABELS: Record<PayMethod, string> = {
  EFECTIVO: 'Efectivo',
  TARJETA: 'Tarjeta',
  TRANSFERENCIA: 'Transferencia',
};

export const CashStatus = {
  ABIERTA: 'ABIERTA',
  CERRADA: 'CERRADA',
} as const;
export type CashStatus = (typeof CashStatus)[keyof typeof CashStatus];

export const DiscountType = {
  MONTO: 'MONTO',
  PORCENTAJE: 'PORCENTAJE',
} as const;
export type DiscountType = (typeof DiscountType)[keyof typeof DiscountType];

export const BillStatus = {
  ABIERTA: 'ABIERTA',
  PAGADA: 'PAGADA',
  ANULADA: 'ANULADA',
} as const;
export type BillStatus = (typeof BillStatus)[keyof typeof BillStatus];

export const SplitMode = {
  NINGUNA: 'NINGUNA',
  IGUALES: 'IGUALES',
  ITEMS: 'ITEMS',
} as const;
export type SplitMode = (typeof SplitMode)[keyof typeof SplitMode];

export const CustomerIdType = {
  CEDULA: 'CEDULA',
  RUC: 'RUC',
  TELEFONO: 'TELEFONO',
  CONSUMIDOR_FINAL: 'CONSUMIDOR_FINAL',
} as const;
export type CustomerIdType = (typeof CustomerIdType)[keyof typeof CustomerIdType];

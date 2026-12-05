/**
 * Apartados de la tienda: el cliente separa prendas con un abono y paga el saldo después.
 */
import { type PayMethod } from './enums';
import { type CustomerInput, type PaymentInput } from './cash';
import { type SaleItemInput } from './sales';

export type LayawayStatus = 'ACTIVO' | 'COMPLETADO' | 'CANCELADO';

export const LAYAWAY_STATUS_LABELS: Record<LayawayStatus, string> = {
  ACTIVO: 'Apartado',
  COMPLETADO: 'Retirado',
  CANCELADO: 'Cancelado',
};

export interface LayawayDto {
  id: string;
  number: number;
  status: LayawayStatus;
  customerName: string;
  phone: string | null;
  notes: string | null;
  /** Fecha límite para retirar (YYYY-MM-DD) y si ya pasó. */
  dueDate: string | null;
  overdue: boolean;
  totalCents: number;
  paidCents: number;
  balanceCents: number;
  items: { productName: string; variantLabel: string; quantity: number; unitPriceCents: number }[];
  payments: { method: PayMethod; amountCents: number; createdAt: string; byName: string }[];
  /** Venta (comprobante) emitida al liquidar. */
  saleId: string | null;
  saleNumber: string | null;
  createdAt: string;
  byName: string;
  cancelReason: string | null;
  refundCents: number;
}

export interface CreateLayawayRequest {
  clientId: string;
  customerName: string;
  phone?: string | null;
  /** YYYY-MM-DD */
  dueDate?: string | null;
  notes?: string | null;
  items: SaleItemInput[];
  /** Abono inicial (puede ir vacío). */
  payments: PaymentInput[];
}

export interface LayawayPaymentRequest {
  payments: PaymentInput[];
}

/** Liquidar: se paga el saldo y se emite la venta completa con los datos del cliente. */
export interface CompleteLayawayRequest {
  clientId: string;
  customer: CustomerInput;
  payments: PaymentInput[];
}

export interface CancelLayawayRequest {
  reason: string;
  /** Devolver lo abonado (sale de la caja abierta). */
  refund: boolean;
  refundMethod?: PayMethod | null;
}

// ─────────────────────────── Apartar desde la tienda online ───────────────────────────

/** Máximo de apartados sin confirmar que puede tener un mismo celular. */
export const MAX_PENDING_LAYAWAY_REQUESTS = 2;

export type LayawayRequestStatus = 'NUEVO' | 'CONFIRMADO' | 'RECHAZADO';

export interface CreateStoreLayawayRequest {
  clientId: string;
  /** El cliente aceptó el aviso de privacidad (el servidor lo exige). */
  privacyAccepted: boolean;
  customerName: string;
  phone: string;
  notes?: string | null;
  items: { variantId: string; quantity: number }[];
}

/**
 * Lo que ve el cliente de su apartado (por el enlace privado): RECIBIDO (la tienda lo revisa),
 * APARTADO (las prendas lo esperan), RETIRADO, RECHAZADO o CANCELADO.
 */
export type PublicLayawayStatus = 'RECIBIDO' | 'APARTADO' | 'RETIRADO' | 'RECHAZADO' | 'CANCELADO';

export interface PublicStoreLayawayDto {
  trackingToken: string;
  status: PublicLayawayStatus;
  /** Número del apartado en la tienda (cuando ya se confirmó). */
  number: number | null;
  customerName: string;
  items: { productName: string; variantLabel: string; quantity: number; unitPriceCents: number }[];
  totalCents: number;
  /** Lo abonado y lo que falta (cuando ya es un apartado). */
  paidCents: number;
  /** Hasta cuándo se guardan las prendas (YYYY-MM-DD). */
  dueDate: string | null;
  /** Días que la tienda guarda las prendas (para explicarlo antes de confirmar). */
  holdDays: number;
  reason: string | null;
  createdAt: string;
  store: {
    name: string;
    slug: string;
    style: string;
    color: string | null;
    whatsapp: string | null;
    address: string | null;
  };
}

/** Para el personal: apartados pedidos desde la tienda online que esperan confirmación. */
export interface LayawayRequestDto {
  id: string;
  status: LayawayRequestStatus;
  customerName: string;
  phone: string;
  notes: string | null;
  items: {
    variantId: string;
    productName: string;
    variantLabel: string;
    quantity: number;
    unitPriceCents: number;
    /** Stock actual (para saber si alcanza antes de confirmar). */
    stock: number;
  }[];
  totalCents: number;
  createdAt: string;
}

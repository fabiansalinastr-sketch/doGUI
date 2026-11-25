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

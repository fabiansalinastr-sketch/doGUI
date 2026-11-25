/**
 * Tienda: ventas de mostrador (escanear, cobrar y descontar el stock).
 */
import { type RateTotals } from './billing';
import { type CustomerInput, type PaymentInput } from './cash';
import { type CustomerIdType, type PayMethod } from './enums';
import { type ElectronicInfoDto } from './sri';

/** Máximo de prendas distintas en una venta. */
export const MAX_SALE_LINES = 100;

export interface SaleItemInput {
  variantId: string;
  quantity: number;
}

export interface CreateSaleRequest {
  /** Id de la pantalla (uuid): un reintento no cobra dos veces. */
  clientId: string;
  /** Ticket de un vendedor que se cobra (la venta queda a su nombre). */
  ticketId?: string | null;
  /** Vendedor que atendió (si la caja vende directo); null = la caja. */
  sellerId?: string | null;
  items: SaleItemInput[];
  discount?: { type: 'MONTO' | 'PORCENTAJE'; value: number; reason: string } | null;
  customer: CustomerInput;
  payments: PaymentInput[];
}

export interface SaleItemDto {
  id: string;
  /** null = línea sin prenda (el envío de un pedido online). */
  variantId: string | null;
  /** Unidades ya devueltas en un cambio. */
  returnedQty: number;
  productName: string;
  variantLabel: string;
  barcode: string;
  quantity: number;
  unitPriceCents: number;
  ivaRateBp: number;
  totalCents: number;
}

export interface SalePaymentDto {
  method: PayMethod;
  amountCents: number;
  receivedCents: number | null;
  changeCents: number | null;
  reference: string | null;
  payerName: string | null;
}

export interface SaleDto {
  id: string;
  number: string;
  status: 'VENDIDA' | 'ANULADA';
  createdAt: string;
  byName: string;
  /** Encabezado del comprobante. */
  business: {
    name: string;
    legalName: string | null;
    ruc: string | null;
    address: string | null;
    phone: string | null;
  };
  customer: {
    idType: CustomerIdType;
    idNumber: string;
    name: string;
    email: string | null;
    aNombreDe: string | null;
  };
  items: SaleItemDto[];
  pricesIncludeIva: boolean;
  grossCents: number;
  discountCents: number;
  discountReason: string | null;
  baseCents: number;
  ivaCents: number;
  totalCents: number;
  byRate: RateTotals[];
  payments: SalePaymentDto[];
  changeCents: number;
  /** Cambio: venta original y lo que se devolvió de ella (va como crédito/descuento). */
  exchangeOf: {
    id: string;
    number: string;
    returns: { productName: string; variantLabel: string; quantity: number }[];
  } | null;
  /** Vendedor que atendió (null = la caja). */
  sellerName: string | null;
  /** Factura electrónica (SRI) y la nota de crédito de su anulación. */
  electronic: ElectronicInfoDto | null;
  voidElectronic: (ElectronicInfoDto & { number: string }) | null;
  /** Venta que liquidó un apartado: se pagó con sus abonos. */
  layaway: { number: number; paidCents: number } | null;
  /** Cambios hechos sobre esta venta. */
  exchanges: { id: string; number: string; voided: boolean }[];
  voided: {
    at: string;
    byName: string;
    reason: string;
    refundMethod: PayMethod;
  } | null;
}

export interface SaleListItemDto {
  id: string;
  number: string;
  status: 'VENDIDA' | 'ANULADA';
  createdAt: string;
  customerName: string;
  units: number;
  totalCents: number;
  byName: string;
}

export interface VoidSaleRequest {
  reason: string;
  refundMethod: PayMethod;
}

/** Cambio de talla o color sobre una venta. */
export interface ExchangeSaleRequest {
  clientId: string;
  /** Prendas que devuelve el cliente (líneas de la venta original). */
  returns: { saleItemId: string; quantity: number }[];
  /** Prendas que se lleva. */
  items: SaleItemInput[];
  customer: CustomerInput;
  payments: PaymentInput[];
}

// ─────────────────────────── Vendedores ───────────────────────────

export type SaleTicketStatus = 'ABIERTO' | 'COBRADO' | 'ANULADO';

/** Ticket que el vendedor manda a caja con las prendas que el cliente se lleva. */
export interface SaleTicketDto {
  id: string;
  number: number;
  status: SaleTicketStatus;
  sellerId: string;
  sellerName: string;
  customerName: string | null;
  createdAt: string;
  saleId: string | null;
  saleNumber: string | null;
  items: {
    variantId: string;
    productName: string;
    variantLabel: string;
    quantity: number;
    unitPriceCents: number;
    /** Stock actual (por si se agotó mientras tanto). */
    stock: number;
  }[];
  totalCents: number;
}

export interface CreateSaleTicketRequest {
  clientId: string;
  items: SaleItemInput[];
  customerName?: string | null;
}

/** Ventas por vendedor en un periodo (para comisiones). */
export interface SellerSalesDto {
  from: string;
  to: string;
  rows: {
    sellerId: string | null;
    name: string;
    sales: number;
    units: number;
    totalCents: number;
  }[];
}

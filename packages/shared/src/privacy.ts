/** Privacidad de los clientes (LOPDP): búsqueda, exportación y eliminación de datos. */

export interface CustomerPrivacyItemDto {
  id: string;
  idType: string;
  idNumber: string | null;
  name: string | null;
  phone: string | null;
  email: string | null;
  createdAt: string;
  invoicesCount: number;
  /** true cuando ya se borraron sus datos personales. */
  anonymized: boolean;
}

export interface CustomerExportDto {
  exportedAt: string;
  customer: {
    id: string;
    idType: string;
    idNumber: string | null;
    name: string | null;
    phone: string | null;
    email: string | null;
    createdAt: string;
  };
  invoices: {
    number: string;
    issuedAt: string;
    customerName: string;
    customerIdNumber: string;
    customerEmail: string | null;
    customerPhone: string | null;
    aNombreDe: string | null;
    totalCents: number;
    /** Transferencias: titular de la cuenta y si se guardó foto del comprobante. */
    transfers: { payerName: string | null; amountCents: number; hasProofPhoto: boolean }[];
  }[];
}

/** Persona que hizo pedidos online (se agrupa por celular). */
export interface OnlineOrderPersonDto {
  phone: string;
  name: string;
  ordersCount: number;
  /** Pedidos aún sin entregar ni cancelar: no se pueden borrar todavía. */
  openCount: number;
}

export interface OnlineOrderExportDto {
  exportedAt: string;
  phone: string;
  orders: {
    kind: 'RESTAURANTE' | 'TIENDA';
    number: number;
    createdAt: string;
    status: string;
    delivery: string;
    payment: string;
    customerName: string;
    email: string | null;
    address: string | null;
    reference: string | null;
    zoneName: string | null;
    notes: string | null;
    totalCents: number;
  }[];
}

export interface AnonymizeOnlineResult {
  webOrders: number;
  storeOrders: number;
  customers: number;
}

/** Días que se guardan nombre, celular y dirección de un pedido online (luego se anonimizan). */
export const ONLINE_ORDER_RETENTION_DAYS = 60;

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

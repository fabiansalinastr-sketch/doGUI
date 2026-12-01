/**
 * Vendedores de doGui: comisionistas independientes. Cada uno tiene un código; el negocio que se
 * crea con ese código queda a su nombre y de ahí salen sus comisiones.
 */

/** Letras y números sin confusiones al dictarlos (sin 0/O, 1/I/L). */
export const SELLER_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const SELLER_CODE_RE = /^[A-Z0-9]{4,10}$/;

/** Código normalizado: mayúsculas, sin espacios ni guiones. */
export function normalizeSellerCode(raw: string): string {
  return raw.toUpperCase().replace(/[\s-]/g, '');
}

/** Prefijo del código a partir del nombre: hasta 3 letras, sin tildes. «Ana Pérez» → «ANA». */
export function sellerCodePrefix(name: string): string {
  const letters = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .replace(/[OIL]/g, '');
  return letters.slice(0, 3) || 'DG';
}

export interface SellerRef {
  id: string;
  name: string;
  code: string;
}

export interface SellerDto extends SellerRef {
  phone: string | null;
  email: string | null;
  idNumber: string | null;
  note: string | null;
  active: boolean;
  createdAt: string;
  stats: {
    /** Negocios a su nombre (todos). */
    businesses: number;
    /** En prueba gratis ahora. */
    trial: number;
    /** Con plan pagado al día o por vencer. */
    paying: number;
    /** Ingreso mensual de sus negocios que pagan (sin IVA; el anual cuenta 1/12). */
    mrrCents: number;
  };
}

export interface SellerRequest {
  name: string;
  phone?: string;
  email?: string;
  idNumber?: string;
  note?: string;
}

export interface SellerUpdateRequest extends Partial<SellerRequest> {
  active?: boolean;
}

export interface AssignSellerRequest {
  /** null = sin vendedor. */
  sellerId: string | null;
}

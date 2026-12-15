import { type AuthUser } from './auth';
import { type Role } from './enums';
import { type SellerRef } from './sellers';
import { type SubscriptionDto } from './subscription';

/**
 * Plataforma doGui: el administrador que vende el sistema ve y gestiona todos los restaurantes.
 * Es una cuenta aparte (no pertenece a ningún restaurante) con su propio inicio de sesión.
 */

export interface PlatformLoginRequest {
  email: string;
  password: string;
}

export interface PlatformAdminDto {
  id: string;
  name: string;
  email: string;
}

export interface PlatformLoginResponse {
  accessToken: string;
  /** Segundos de validez del token. */
  expiresIn: number;
  admin: PlatformAdminDto;
}

export interface PlatformOwnerDto {
  id: string;
  name: string;
  email: string | null;
  /** Solo si tiene PIN: el PIN está cifrado y no se puede ver. */
  hasPin: boolean;
  active: boolean;
  lastLoginAt: string | null;
}

export interface PlatformRestaurantDto {
  id: string;
  name: string;
  businessType: 'RESTAURANTE' | 'TIENDA';
  slug: string;
  ruc: string | null;
  createdAt: string;
  suspendedAt: string | null;
  suspendedReason: string | null;
  /** Negocio que ya no funciona: oculto en el panel y sin acceso. null = en uso. */
  archivedAt: string | null;
  /** Pagos de suscripción a doGui registrados (con pagos no se puede eliminar, solo archivar). */
  subscriptionPayments: number;
  subscription: SubscriptionDto;
  /** Vendedor que hizo la venta (null = sin vendedor). */
  seller: SellerRef | null;
  /** Usuarios activos por rol. */
  users: Record<Role, number>;
  inactiveUsers: number;
  owners: PlatformOwnerDto[];
  /** Dispositivos vinculados (sin desvincular). */
  devices: number;
  activity: {
    /** Ventas cobradas en el mes actual (hora de Ecuador). */
    salesMonthCents: number;
    ordersMonth: number;
    /** Último movimiento: pedido, ingreso o uso de un dispositivo. */
    lastActivityAt: string | null;
  };
}

export interface PlatformOverviewDto {
  /** Mes de la actividad, YYYY-MM. */
  month: string;
  /** Último respaldo de la base de datos (scripts/respaldo.ps1), o null si nunca se hizo. */
  lastBackup: { at: string; file: string; sizeBytes: number } | null;
  totals: {
    restaurants: number;
    active: number;
    suspended: number;
    /** Archivados: no cuentan en los demás totales. */
    archived: number;
    users: number;
    owners: number;
    ownersWithPin: number;
    salesMonthCents: number;
    /** Ingreso mensual recurrente de las suscripciones pagadas (sin IVA; el anual cuenta 1/12). */
    mrrCents: number;
    /** Negocios en prueba, por vencer (≤ 5 días) y vencidos. */
    trial: number;
    dueSoon: number;
    expired: number;
  };
  restaurants: PlatformRestaurantDto[];
}

export interface PlatformCreateRestaurantRequest {
  name: string;
  legalName?: string;
  ruc?: string;
  address?: string;
  phone?: string;
  ownerName: string;
  ownerEmail: string;
  /** Si no se da, se genera una contraseña temporal. */
  ownerPassword?: string;
  ownerPin?: string;
  /** RESTAURANTE (por defecto) o TIENDA. */
  businessType?: 'RESTAURANTE' | 'TIENDA';
  /** Vendedor que hizo la venta: queda a su nombre para su comisión. */
  sellerId?: string;
}

/** Entrar a un negocio como su dueño desde la plataforma (soporte): una sesión normal de dueño. */
export interface PlatformEnterResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: AuthUser;
  restaurantName: string;
  businessType: 'RESTAURANTE' | 'TIENDA';
}

export interface PlatformCreateRestaurantResponse {
  restaurantId: string;
  slug: string;
  ownerEmail: string;
  /** Se muestra una sola vez: entrégala al dueño. */
  generatedPassword: string | null;
  /** El correo ya tenía cuenta en doGui: el local se agregó a ella y la clave no cambia. */
  joinedExistingAccount: boolean;
}

export interface PlatformSuspendRequest {
  reason: string;
}

/** Contraseña nueva de un dueño (se muestra una sola vez). */
export interface PlatformResetPasswordResponse {
  ownerName: string;
  restaurantName: string;
  email: string;
  generatedPassword: string;
  /** Sesiones abiertas que se cerraron. */
  sessionsClosed: number;
}

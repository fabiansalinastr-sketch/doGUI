import { type Role } from './enums';
import { type SubscriptionDto } from './subscription';

export const PIN_LENGTH = 4;

/** Pantalla de inicio de cada rol en la web. */
export const ROLE_HOME: Record<Role, string> = {
  DUENO: '/panel',
  MESERO: '/mesero',
  COCINA: '/cocina',
  CAJERO: '/caja',
  SUPERVISOR: '/mesero',
  REPARTIDOR: '/reparto',
  VENDEDOR: '/tienda/vendedor',
};

/** Pantalla de inicio según el rol y el tipo de negocio (en una tienda: dueño → /tienda, caja → vender). */
export function homeFor(role: Role, businessType?: 'RESTAURANTE' | 'TIENDA'): string {
  if (businessType === 'TIENDA' && role === 'DUENO') return '/tienda';
  if (businessType === 'TIENDA' && role === 'CAJERO') return '/tienda/vender';
  return ROLE_HOME[role];
}

export interface AuthUser {
  id: string;
  name: string;
  role: Role;
  restaurantId: string;
  /** Dispositivo compartido desde el que inició sesión con PIN (null si fue con contraseña). */
  deviceId: string | null;
  /**
   * Cuenta con la que entró (correo y contraseña). Solo esas sesiones pueden cambiar de local y
   * ver el consolidado; null con PIN o al «entrar como dueño» desde la plataforma.
   */
  accountId?: string | null;
}

/** Un local (restaurante o tienda) de la cuenta del dueño. */
export interface LocalSummary {
  id: string;
  name: string;
  businessType: 'RESTAURANTE' | 'TIENDA';
  /** Suspendido por la plataforma: aparece en la lista pero no se puede entrar. */
  suspended: boolean;
}

export interface SwitchLocalRequest {
  restaurantId: string;
  refreshToken: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  /** Segundos de vida del token de acceso. */
  expiresIn: number;
}

export interface LoginResponse extends AuthTokens {
  user: AuthUser;
  /** Locales de la cuenta (solo al entrar con correo y contraseña o al cambiar de local). */
  locales?: LocalSummary[];
}

export interface LinkDeviceResponse {
  deviceToken: string;
  device: { id: string; name: string };
  restaurant: { id: string; name: string };
}

export interface RestaurantSummary {
  id: string;
  name: string;
  /** RESTAURANTE | TIENDA: decide qué pantallas ve el negocio. */
  businessType: 'RESTAURANTE' | 'TIENDA';
  /** Estilo de las pantallas del personal y el color de la marca (null = naranja de doGui). */
  appTheme: string;
  brandColor: string | null;
  timezone: string;
  ivaRateBp: number;
  pricesIncludeIva: boolean;
  serviceEnabled: boolean;
  serviceRateBp: number;
  kitchenAlertMinutes: number;
  autoLockMinutes: number;
  consumidorFinalLimitCents: number;
}

export interface MeResponse {
  user: AuthUser;
  restaurant: RestaurantSummary;
  /** Suscripción a doGui: solo para el dueño (null para el resto del personal). */
  subscription: SubscriptionDto | null;
  /** Locales de su cuenta, para el selector de local (vacío si no entró con su cuenta). */
  locales: LocalSummary[];
}

export interface UserDto {
  id: string;
  name: string;
  role: Role;
  email: string | null;
  active: boolean;
  hasPin: boolean;
  hasPassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  /** Eliminado con historial: oculto e inactivo (se puede recuperar). */
  deletedAt: string | null;
}

/** Resultado de «Eliminar»: borrado por completo u ocultado porque tiene historial. */
export interface DeleteResult {
  result: 'BORRADO' | 'OCULTO';
}

export interface DeviceDto {
  id: string;
  name: string;
  linkedBy: string;
  lastSeenAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

import { type MeResponse, type Role } from '@dogui/shared';
import { createContext } from 'react';
import { type DeviceInfo } from './session';

export type AuthStatus = 'cargando' | 'anonimo' | 'autenticado';

export interface AuthState {
  status: AuthStatus;
  me: MeResponse | null;
  device: DeviceInfo | null;
  /** Devuelve la sesión: con varios locales, la app ofrece elegir en cuál trabajar. */
  login(email: string, password: string): Promise<MeResponse>;
  pinLogin(pin: string): Promise<Role>;
  linkDevice(name: string): Promise<void>;
  logout(): Promise<void>;
  /** Dueño con varios locales: pasa a otro local sin volver a iniciar sesión (recarga la app). */
  switchLocal(restaurantId: string): Promise<void>;
}

export const AuthContext = createContext<AuthState | null>(null);

import { type MeResponse, type Role } from '@dogui/shared';
import { createContext } from 'react';
import { type DeviceInfo } from './session';

export type AuthStatus = 'cargando' | 'anonimo' | 'autenticado';

export interface AuthState {
  status: AuthStatus;
  me: MeResponse | null;
  device: DeviceInfo | null;
  login(email: string, password: string): Promise<Role>;
  pinLogin(pin: string): Promise<Role>;
  linkDevice(name: string): Promise<void>;
  logout(): Promise<void>;
}

export const AuthContext = createContext<AuthState | null>(null);

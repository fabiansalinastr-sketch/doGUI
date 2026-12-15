import { type AuthUser, type Role } from '@dogui/shared';
import { type Request } from 'express';

/** Contenido del token de acceso (JWT). */
export interface JwtPayload {
  sub: string;
  rid: string;
  role: Role;
  name: string;
  did: string | null;
  /** Cuenta del dueño si entró con correo y contraseña (ver AuthUser.accountId). */
  aid?: string | null;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

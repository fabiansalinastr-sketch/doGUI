import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import { type AuthUser, type Role } from '@dogui/shared';
import { type AuthenticatedRequest } from './auth.types';

export const IS_PUBLIC_KEY = 'dogui:public';
export const ROLES_KEY = 'dogui:roles';

/** La ruta no requiere sesión (login, PIN, refresh, health). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Solo estos roles pueden usar la ruta. Sin @Roles, basta con estar autenticado. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/** Usuario autenticado de la petición. */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  const user = ctx.switchToHttp().getRequest<AuthenticatedRequest>().user;
  if (!user) throw new Error('CurrentUser usado en una ruta pública');
  return user;
});

import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { type Role, roleAllowed } from '@dogui/shared';
import { type AuthenticatedRequest, type JwtPayload } from './auth.types';
import { IS_PUBLIC_KEY, ROLES_KEY } from './decorators';

/**
 * Guard global: exige un token de acceso válido salvo en rutas @Public().
 * No consulta la base de datos (el token dura pocos minutos; el refresh sí valida al usuario).
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const [scheme, token] = (req.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Debes iniciar sesión.');
    }
    try {
      const p = await this.jwt.verifyAsync<JwtPayload>(token);
      req.user = {
        id: p.sub,
        restaurantId: p.rid,
        role: p.role,
        name: p.name,
        deviceId: p.did,
        accountId: p.aid ?? null,
      };
      return true;
    } catch {
      throw new UnauthorizedException('Tu sesión expiró. Vuelve a iniciar sesión.');
    }
  }
}

/**
 * Guard global: aplica @Roles(...). El dueño pasa siempre ("ve todo"): puede operar como
 * mesero, cocina o caja para supervisar o cubrir un puesto.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!roles || roles.length === 0) return true;
    const user = context.switchToHttp().getRequest<AuthenticatedRequest>().user;
    // El dueño puede todo; el supervisor, lo de meseros y cocina.
    if (!user || !roleAllowed(user.role, roles)) {
      throw new ForbiddenException('Tu rol no tiene permiso para realizar esta acción.');
    }
    return true;
  }
}

import { createHmac } from 'node:crypto';
import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { type Request } from 'express';
import { type Env } from '../config/env';

/**
 * Sesión del administrador de doGui. Usa un secreto DISTINTO al de los restaurantes (derivado
 * del mismo JWT_ACCESS_SECRET): un token de restaurante no sirve en la plataforma ni al revés.
 */
export const PLATFORM_AUDIENCE = 'dogui-plataforma';
export const PLATFORM_TOKEN_TTL_SECONDS = 8 * 60 * 60;

export interface PlatformJwtPayload {
  sub: string;
  name: string;
  email: string;
}

export interface PlatformAdminContext {
  id: string;
  name: string;
  email: string;
}

type PlatformRequest = Request & { platformAdmin?: PlatformAdminContext };

export function platformSecret(config: ConfigService<Env, true>): string {
  return createHmac('sha256', config.get('JWT_ACCESS_SECRET', { infer: true }))
    .update('dogui:plataforma')
    .digest('hex');
}

@Injectable()
export class PlatformGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<PlatformRequest>();
    const [scheme, token] = (req.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Inicia sesión como administrador de doGui.');
    }
    try {
      const p = await this.jwt.verifyAsync<PlatformJwtPayload>(token, {
        secret: platformSecret(this.config),
        audience: PLATFORM_AUDIENCE,
        issuer: 'dogui',
      });
      req.platformAdmin = { id: p.sub, name: p.name, email: p.email };
      return true;
    } catch {
      throw new UnauthorizedException('Tu sesión de administrador expiró. Vuelve a entrar.');
    }
  }
}

export const CurrentAdmin = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): PlatformAdminContext =>
    ctx.switchToHttp().getRequest<PlatformRequest>().platformAdmin!,
);

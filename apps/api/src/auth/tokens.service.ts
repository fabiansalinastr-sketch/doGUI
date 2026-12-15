import { createHash, randomBytes } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { type AuthTokens, type AuthUser } from '@dogui/shared';
import { type Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { assertNotSuspended } from './suspension';
import { type JwtPayload } from './auth.types';

export type SessionKind = 'pin' | 'password';

/** Un refresh usado de nuevo dentro de esta ventana se trata como carrera entre pestañas, no robo. */
const REUSE_GRACE_MS = 30_000;

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function randomToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Emite y rota tokens. Acceso: JWT corto (15 min). Refresh: valor aleatorio opaco, guardado
 * como hash, de un solo uso (rotación). Si un refresh ya usado reaparece fuera de la ventana de
 * gracia, se asume robo y se revocan todas las sesiones del usuario.
 *
 * Usa PrismaService sin filtro porque corre antes de que exista un usuario en contexto.
 */
@Injectable()
export class TokensService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async issue(user: AuthUser, kind: SessionKind): Promise<AuthTokens> {
    const payload: JwtPayload = {
      sub: user.id,
      rid: user.restaurantId,
      role: user.role,
      name: user.name,
      did: user.deviceId,
      aid: user.accountId ?? null,
    };
    const expiresIn = this.config.get('ACCESS_TOKEN_TTL_SECONDS', { infer: true });
    const accessToken = await this.jwt.signAsync(payload, { expiresIn });

    const refreshToken = randomToken();
    const ttlMs =
      kind === 'pin'
        ? this.config.get('PIN_SESSION_HOURS', { infer: true }) * 3_600_000
        : this.config.get('PASSWORD_SESSION_DAYS', { infer: true }) * 86_400_000;
    await this.prisma.refreshToken.create({
      data: {
        restaurantId: user.restaurantId,
        userId: user.id,
        deviceId: user.deviceId,
        accountId: user.accountId ?? null,
        tokenHash: sha256(refreshToken),
        expiresAt: new Date(Date.now() + ttlMs),
      },
    });
    return { accessToken, refreshToken, expiresIn };
  }

  async rotate(refreshToken: string): Promise<{ tokens: AuthTokens; user: AuthUser }> {
    const invalid = () => new UnauthorizedException('Tu sesión terminó. Vuelve a iniciar sesión.');
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(refreshToken) },
      include: {
        user: { include: { restaurant: { select: { suspendedAt: true } } } },
        device: true,
      },
    });
    if (!stored) throw invalid();

    if (stored.revokedAt) {
      if (Date.now() - stored.revokedAt.getTime() > REUSE_GRACE_MS) {
        await this.revokeAllForUser(stored.userId);
      }
      throw invalid();
    }
    if (stored.expiresAt < new Date() || !stored.user.active) throw invalid();
    if (stored.device?.revokedAt) {
      throw new UnauthorizedException('Este dispositivo fue desvinculado.');
    }
    assertNotSuspended(stored.user.restaurant);

    // Marca el token como usado; si otra petición se adelantó, count = 0.
    const { count } = await this.prisma.refreshToken.updateMany({
      where: { id: stored.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count === 0) throw invalid();

    const user: AuthUser = {
      id: stored.user.id,
      name: stored.user.name,
      role: stored.user.role,
      restaurantId: stored.user.restaurantId,
      deviceId: stored.deviceId,
      // Si el dueño dejó de tener esa cuenta en este local, la sesión ya no es de la cuenta.
      accountId:
        stored.accountId && stored.accountId === stored.user.accountId ? stored.accountId : null,
    };
    const kind: SessionKind = stored.deviceId ? 'pin' : 'password';
    return { tokens: await this.issue(user, kind), user };
  }

  async revoke(refreshToken: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: sha256(refreshToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** Cierra todas sus sesiones y deja de enviarle avisos push. */
  async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.prisma.pushSubscription.deleteMany({ where: { userId } });
  }

  /** Cierra las sesiones del dispositivo y deja de enviarle avisos push. */
  async revokeAllForDevice(deviceId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { deviceId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.prisma.pushSubscription.deleteMany({ where: { deviceId } });
  }
}

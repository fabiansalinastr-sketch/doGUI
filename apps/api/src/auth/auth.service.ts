import { HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { assertNotSuspended } from './suspension';
import {
  type AuthUser,
  type LinkDeviceResponse,
  type LoginResponse,
  type MeResponse,
  subscriptionOf,
} from '@dogui/shared';
import { type User } from '@prisma/client';
import { type Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { hashSecret, needsRehash, pinLookup, verifySecret } from './crypto';
import { randomToken, sha256, TokensService } from './tokens.service';

/** Intentos de PIN fallidos seguidos antes de bloquear el dispositivo. */
export const PIN_MAX_ATTEMPTS = 5;
export const PIN_LOCK_MINUTES = 2;

const toAuthUser = (u: User, deviceId: string | null): AuthUser => ({
  id: u.id,
  name: u.name,
  role: u.role,
  restaurantId: u.restaurantId,
  deviceId,
});

/**
 * Inicio de sesión. Usa PrismaService sin filtro de restaurante porque aquí todavía no hay
 * usuario autenticado; cada consulta se limita a mano por token, correo o dispositivo.
 */
@Injectable()
export class AuthService {
  /** Hash bcrypt de relleno: iguala el tiempo de respuesta cuando el correo no existe. */
  private readonly dummyHash = hashSecret('dogui-relleno-para-tiempo-constante');

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokensService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async login(email: string, password: string): Promise<LoginResponse> {
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { restaurant: { select: { suspendedAt: true } } },
    });
    const ok = await verifySecret(password, user?.passwordHash ?? (await this.dummyHash));
    if (!user || !user.passwordHash || !ok || !user.active) {
      throw new UnauthorizedException('Correo o contraseña incorrectos.');
    }
    assertNotSuspended(user.restaurant);
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        lastLoginAt: new Date(),
        // Hash antiguo (bcrypt): se actualiza al formato actual ahora que se conoce la clave.
        ...(needsRehash(user.passwordHash) ? { passwordHash: await hashSecret(password) } : {}),
      },
    });
    const authUser = toAuthUser(user, null);
    return { ...(await this.tokens.issue(authUser, 'password')), user: authUser };
  }

  async linkDevice(owner: AuthUser, name: string): Promise<LinkDeviceResponse> {
    const deviceToken = randomToken();
    const device = await this.prisma.device.create({
      data: {
        restaurantId: owner.restaurantId,
        name,
        tokenHash: sha256(deviceToken),
        linkedById: owner.id,
      },
      include: { restaurant: { select: { id: true, name: true } } },
    });
    return {
      deviceToken,
      device: { id: device.id, name: device.name },
      restaurant: device.restaurant,
    };
  }

  async pinLogin(deviceToken: string, pin: string): Promise<LoginResponse> {
    const device = await this.prisma.device.findUnique({
      where: { tokenHash: sha256(deviceToken) },
      include: { restaurant: { select: { suspendedAt: true } } },
    });
    if (!device || device.revokedAt) {
      throw new UnauthorizedException(
        'Este dispositivo no está vinculado. Pide al dueño que lo vincule.',
      );
    }
    assertNotSuspended(device.restaurant);

    const now = new Date();
    if (device.pinLockedUntil && device.pinLockedUntil > now) {
      const secs = Math.ceil((device.pinLockedUntil.getTime() - now.getTime()) / 1000);
      throw new HttpException(
        `Demasiados intentos. Espera ${Math.ceil(secs / 60)} min antes de volver a intentar.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const pepper = this.config.get('AUTH_PIN_PEPPER', { infer: true });
    const user = await this.prisma.user.findUnique({
      where: {
        restaurantId_pinLookup: {
          restaurantId: device.restaurantId,
          pinLookup: pinLookup(pepper, device.restaurantId, pin),
        },
      },
    });
    const valid = user?.active && user.pinHash && (await verifySecret(pin, user.pinHash));

    if (!user || !valid) {
      const attempts = device.pinFailedAttempts + 1;
      const locked = attempts >= PIN_MAX_ATTEMPTS;
      await this.prisma.device.update({
        where: { id: device.id },
        data: locked
          ? {
              pinFailedAttempts: 0,
              pinLockedUntil: new Date(now.getTime() + PIN_LOCK_MINUTES * 60_000),
            }
          : { pinFailedAttempts: attempts },
      });
      if (locked) {
        throw new HttpException(
          `Demasiados intentos. Espera ${PIN_LOCK_MINUTES} min antes de volver a intentar.`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      throw new UnauthorizedException('PIN incorrecto.');
    }

    await this.prisma.$transaction([
      this.prisma.device.update({
        where: { id: device.id },
        data: { pinFailedAttempts: 0, pinLockedUntil: null, lastSeenAt: now },
      }),
      this.prisma.user.update({
        where: { id: user.id },
        data: {
          lastLoginAt: now,
          ...(user.pinHash && needsRehash(user.pinHash) ? { pinHash: await hashSecret(pin) } : {}),
        },
      }),
    ]);
    const authUser = toAuthUser(user, device.id);
    return { ...(await this.tokens.issue(authUser, 'pin')), user: authUser };
  }

  async me(auth: AuthUser): Promise<MeResponse> {
    const user = await this.prisma.user.findFirst({
      where: { id: auth.id, restaurantId: auth.restaurantId, active: true },
      include: { restaurant: true },
    });
    if (!user) throw new UnauthorizedException('Tu usuario ya no está activo.');
    assertNotSuspended(user.restaurant);
    const r = user.restaurant;
    return {
      user: toAuthUser(user, auth.deviceId),
      restaurant: {
        id: r.id,
        name: r.name,
        businessType: r.businessType === 'TIENDA' ? 'TIENDA' : 'RESTAURANTE',
        appTheme: r.appTheme,
        brandColor: r.appBrand ? r.cartaColor : null,
        timezone: r.timezone,
        ivaRateBp: r.ivaRateBp,
        pricesIncludeIva: r.pricesIncludeIva,
        serviceEnabled: r.serviceEnabled,
        serviceRateBp: r.serviceRateBp,
        kitchenAlertMinutes: r.kitchenAlertMinutes,
        autoLockMinutes: r.autoLockMinutes,
        consumidorFinalLimitCents: r.consumidorFinalLimitCents,
      },
      // Solo el dueño ve el estado de la suscripción (para el aviso de vencimiento).
      subscription: user.role === 'DUENO' ? subscriptionOf(r.plan, r.paidUntil) : null,
    };
  }
}

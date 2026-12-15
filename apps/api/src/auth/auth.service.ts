import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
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
import { AccountsService } from './accounts.service';
import { hashSecret, needsRehash, pinLookup, verifySecret } from './crypto';
import { randomToken, sha256, TokensService } from './tokens.service';

/** Intentos de PIN fallidos seguidos antes de bloquear el dispositivo. */
export const PIN_MAX_ATTEMPTS = 5;
export const PIN_LOCK_MINUTES = 2;

const toAuthUser = (
  u: User,
  deviceId: string | null,
  accountId: string | null = null,
): AuthUser => ({
  id: u.id,
  name: u.name,
  role: u.role,
  restaurantId: u.restaurantId,
  deviceId,
  accountId,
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
    private readonly accounts: AccountsService,
  ) {}

  /**
   * Dueño: correo y contraseña de su cuenta. El token es para UN local: el indicado, o el último
   * en el que entró (o el primero que no esté suspendido). Devuelve la lista de sus locales.
   */
  async login(email: string, password: string, restaurantId?: string): Promise<LoginResponse> {
    const account = await this.prisma.account.findUnique({ where: { email } });
    const ok = await verifySecret(password, account?.passwordHash ?? (await this.dummyHash));
    const invalid = () => new UnauthorizedException('Correo o contraseña incorrectos.');
    if (!account || !account.passwordHash || !ok) throw invalid();

    const owners = await this.prisma.user.findMany({
      where: { accountId: account.id, role: 'DUENO', active: true, deletedAt: null },
      include: { restaurant: { select: { suspendedAt: true } } },
      orderBy: { createdAt: 'asc' },
    });
    if (owners.length === 0) throw invalid();
    let user: (typeof owners)[number] | undefined;
    if (restaurantId) {
      user = owners.find((u) => u.restaurantId === restaurantId);
      if (!user) throw new ForbiddenException('No tienes acceso a ese local.');
    } else {
      const open = owners.filter((u) => !u.restaurant.suspendedAt);
      user = open.find((u) => u.restaurantId === account.lastRestaurantId) ?? open[0] ?? owners[0]!;
    }
    assertNotSuspended(user.restaurant);

    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.account.update({
        where: { id: account.id },
        data: {
          lastLoginAt: now,
          lastRestaurantId: user.restaurantId,
          // Hash antiguo (bcrypt): se actualiza al formato actual ahora que se conoce la clave.
          ...(needsRehash(account.passwordHash)
            ? { passwordHash: await hashSecret(password) }
            : {}),
        },
      }),
      this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: now } }),
    ]);
    const authUser = toAuthUser(user, null, account.id);
    return {
      ...(await this.tokens.issue(authUser, 'password')),
      user: authUser,
      locales: await this.accounts.locales(account.id),
    };
  }

  /**
   * Cambia de local sin volver a iniciar sesión: el dueño entró con su cuenta y pide un token
   * para otro local de esa misma cuenta. El refresh actual se cierra y se emite uno nuevo, del
   * usuario de ese local; así cada token sigue siendo de un solo restaurante.
   */
  async switchLocal(
    auth: AuthUser,
    restaurantId: string,
    refreshToken: string,
  ): Promise<LoginResponse> {
    const accountId = auth.accountId;
    if (!accountId || auth.deviceId) {
      throw new ForbiddenException('Para cambiar de local entra con tu correo y contraseña.');
    }
    const target = await this.prisma.user.findFirst({
      where: { accountId, restaurantId, role: 'DUENO', active: true, deletedAt: null },
      include: { restaurant: { select: { suspendedAt: true } } },
    });
    if (!target) throw new ForbiddenException('No tienes acceso a ese local.');
    assertNotSuspended(target.restaurant);

    // El refresh debe ser el de esta misma sesión (usuario y cuenta): se marca como usado.
    const { count } = await this.prisma.refreshToken.updateMany({
      where: {
        tokenHash: sha256(refreshToken),
        userId: auth.id,
        accountId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { revokedAt: new Date() },
    });
    if (count === 0) {
      throw new UnauthorizedException('Tu sesión terminó. Vuelve a iniciar sesión.');
    }
    await this.prisma.$transaction([
      this.prisma.account.update({
        where: { id: accountId },
        data: { lastRestaurantId: restaurantId },
      }),
      this.prisma.user.update({ where: { id: target.id }, data: { lastLoginAt: new Date() } }),
    ]);
    const authUser = toAuthUser(target, null, accountId);
    return {
      ...(await this.tokens.issue(authUser, 'password')),
      user: authUser,
      locales: await this.accounts.locales(accountId),
    };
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
    const accountId = auth.accountId && auth.accountId === user.accountId ? auth.accountId : null;
    const r = user.restaurant;
    return {
      user: toAuthUser(user, auth.deviceId, accountId),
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
      locales: accountId ? await this.accounts.locales(accountId) : [],
    };
  }
}

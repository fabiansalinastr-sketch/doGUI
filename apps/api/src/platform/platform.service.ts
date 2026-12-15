import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  type AuthUser,
  DomainEventType,
  localDateKey,
  type PlatformEnterResponse,
  type PlatformCreateRestaurantRequest,
  type PlatformCreateRestaurantResponse,
  type PlatformLoginResponse,
  type PlatformOverviewDto,
  type PlatformResetPasswordResponse,
  type PlatformRestaurantDto,
  monthlyRecurringCents,
  type Role,
  subscriptionOf,
  SUSPENSION_ARCHIVADO,
  SUSPENSION_POR_PAGO,
  TIMEZONE,
  TRIAL_DAYS,
} from '@dogui/shared';
import { Prisma } from '@prisma/client';
import { resetOwnerPassword } from '../admin/restablecer-clave';
import { createRestaurant, deleteRestaurants, ProvisioningError } from '../admin/restaurants';
import { hashSecret, needsRehash, verifySecret } from '../auth/crypto';
import { TokensService } from '../auth/tokens.service';
import { type Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { SellersService, toRef } from './sellers.service';
import {
  PLATFORM_AUDIENCE,
  PLATFORM_TOKEN_TTL_SECONDS,
  type PlatformAdminContext,
  type PlatformJwtPayload,
  platformSecret,
} from './platform-auth';

const n = (v: bigint | number | null | undefined): number =>
  v === null || v === undefined ? 0 : Number(v);
const latest = (...dates: (Date | null | undefined)[]): Date | null => {
  const ds = dates.filter((d): d is Date => d instanceof Date);
  return ds.length ? new Date(Math.max(...ds.map((d) => d.getTime()))) : null;
};

/**
 * Plataforma doGui: vista de TODOS los restaurantes para quien vende el sistema.
 *
 * Es la única parte de la API que consulta varios restaurantes a la vez, por eso usa el cliente
 * Prisma sin filtro (PrismaService) y vive aparte, detrás de su propio inicio de sesión
 * (PlatformGuard). Nunca devuelve hashes de PIN o contraseña: solo si el dueño tiene PIN.
 */
@Injectable()
export class PlatformService {
  private readonly dummyHash = hashSecret('dogui-plataforma-relleno');
  private readonly logger = new Logger(PlatformService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<Env, true>,
    private readonly realtime: RealtimeService,
    private readonly tokens: TokensService,
    private readonly sellers: SellersService,
  ) {}

  async login(email: string, password: string): Promise<PlatformLoginResponse> {
    const admin = await this.prisma.platformAdmin.findUnique({ where: { email } });
    const ok = await verifySecret(password, admin?.passwordHash ?? (await this.dummyHash));
    if (!admin || !ok) throw new UnauthorizedException('Correo o contraseña incorrectos.');
    await this.prisma.platformAdmin.update({
      where: { id: admin.id },
      data: {
        lastLoginAt: new Date(),
        ...(needsRehash(admin.passwordHash) ? { passwordHash: await hashSecret(password) } : {}),
      },
    });
    const payload: PlatformJwtPayload = { sub: admin.id, name: admin.name, email: admin.email };
    const accessToken = await this.jwt.signAsync(payload, {
      secret: platformSecret(this.config),
      audience: PLATFORM_AUDIENCE,
      issuer: 'dogui',
      expiresIn: PLATFORM_TOKEN_TTL_SECONDS,
    });
    return {
      accessToken,
      expiresIn: PLATFORM_TOKEN_TTL_SECONDS,
      admin: { id: admin.id, name: admin.name, email: admin.email },
    };
  }

  async overview(): Promise<PlatformOverviewDto> {
    const month = localDateKey(new Date(), TIMEZONE).slice(0, 7);
    const [restaurants, users, devices, sales, lastOrders, lastBackup] = await Promise.all([
      this.prisma.restaurant.findMany({
        orderBy: { createdAt: 'asc' },
        include: {
          seller: { select: { id: true, name: true, code: true } },
          _count: { select: { subscriptionPayments: true } },
        },
      }),
      this.prisma.user.findMany({
        select: {
          id: true,
          restaurantId: true,
          name: true,
          role: true,
          account: { select: { email: true } },
          active: true,
          lastLoginAt: true,
          // Solo se pide si existe, nunca el valor.
          pinHash: true,
        },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.device.groupBy({
        by: ['restaurantId'],
        where: { revokedAt: null },
        _count: { _all: true },
        _max: { lastSeenAt: true },
      }),
      this.prisma.$queryRaw<{ restaurantId: string; sales: bigint; orders: bigint }[]>(
        Prisma.sql`
          SELECT b."restaurantId", SUM(b."totalCents") AS sales,
                 COUNT(DISTINCT b."orderId") AS orders
          FROM bills b
          WHERE b.status = 'PAGADA'
            AND b."paidAt" >= (${`${month}-01`}::date::timestamp AT TIME ZONE ${TIMEZONE})
          GROUP BY b."restaurantId"`,
      ),
      this.prisma.order.groupBy({ by: ['restaurantId'], _max: { openedAt: true } }),
      this.prisma.backupRun.findFirst({ orderBy: { createdAt: 'desc' } }),
    ]);

    const now = new Date();
    const list: PlatformRestaurantDto[] = restaurants.map((r) => {
      const mine = users.filter((u) => u.restaurantId === r.id);
      const counts: Record<Role, number> = {
        DUENO: 0,
        MESERO: 0,
        COCINA: 0,
        CAJERO: 0,
        SUPERVISOR: 0,
        REPARTIDOR: 0,
        VENDEDOR: 0,
      };
      for (const u of mine) if (u.active) counts[u.role] += 1;
      const dev = devices.find((d) => d.restaurantId === r.id);
      const s = sales.find((x) => x.restaurantId === r.id);
      const lastOrder = lastOrders.find((o) => o.restaurantId === r.id)?._max.openedAt;
      return {
        id: r.id,
        name: r.name,
        businessType: r.businessType === 'TIENDA' ? 'TIENDA' : 'RESTAURANTE',
        slug: r.slug,
        ruc: r.ruc,
        createdAt: r.createdAt.toISOString(),
        suspendedAt: r.suspendedAt?.toISOString() ?? null,
        suspendedReason: r.suspendedReason,
        archivedAt: r.archivedAt?.toISOString() ?? null,
        subscriptionPayments: r._count.subscriptionPayments,
        subscription: subscriptionOf(r.plan, r.paidUntil, now),
        seller: r.seller ? toRef(r.seller) : null,
        users: counts,
        inactiveUsers: mine.filter((u) => !u.active).length,
        owners: mine
          .filter((u) => u.role === 'DUENO')
          .map((u) => ({
            id: u.id,
            name: u.name,
            email: u.account?.email ?? null,
            hasPin: u.pinHash !== null,
            active: u.active,
            lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
          })),
        devices: dev?._count._all ?? 0,
        activity: {
          salesMonthCents: n(s?.sales),
          ordersMonth: n(s?.orders),
          lastActivityAt:
            latest(
              lastOrder,
              dev?._max.lastSeenAt,
              ...mine.map((u) => u.lastLoginAt),
            )?.toISOString() ?? null,
        },
      };
    });

    // Los archivados ya no funcionan: no cuentan en los totales (se listan aparte).
    const live = list.filter((r) => !r.archivedAt);
    const owners = live.flatMap((r) => r.owners).filter((o) => o.active);
    const liveIds = new Set(live.map((r) => r.id));
    return {
      month,
      lastBackup: lastBackup
        ? {
            at: lastBackup.createdAt.toISOString(),
            file: lastBackup.file,
            sizeBytes: Number(lastBackup.sizeBytes),
          }
        : null,
      totals: {
        restaurants: live.length,
        active: live.filter((r) => !r.suspendedAt).length,
        suspended: live.filter((r) => r.suspendedAt).length,
        archived: list.length - live.length,
        users: users.filter((u) => u.active && liveIds.has(u.restaurantId)).length,
        owners: owners.length,
        ownersWithPin: owners.filter((o) => o.hasPin).length,
        salesMonthCents: live.reduce((sum, r) => sum + r.activity.salesMonthCents, 0),
        // Solo negocios funcionando con un plan pagado (ni prueba, ni vencidos, ni suspendidos).
        mrrCents: list
          .filter((r) => !r.suspendedAt && ['AL_DIA', 'POR_VENCER'].includes(r.subscription.status))
          .reduce((sum, r) => sum + monthlyRecurringCents(r.subscription.plan), 0),
        trial: live.filter((r) => !r.suspendedAt && r.subscription.status === 'PRUEBA').length,
        dueSoon: live.filter((r) => !r.suspendedAt && r.subscription.status === 'POR_VENCER')
          .length,
        expired: live.filter((r) => r.subscription.status === 'VENCIDO').length,
      },
      restaurants: list,
    };
  }

  async createRestaurant(
    dto: PlatformCreateRestaurantRequest,
    admin: PlatformAdminContext,
  ): Promise<PlatformCreateRestaurantResponse> {
    // Antes de crear nada: el vendedor debe existir y estar activo.
    if (dto.sellerId) await this.sellers.requireActive(dto.sellerId);
    try {
      const r = await createRestaurant(
        this.prisma,
        {
          name: dto.name,
          legalName: dto.legalName,
          ruc: dto.ruc,
          address: dto.address,
          phone: dto.phone,
          businessType: dto.businessType,
          owner: {
            name: dto.ownerName,
            email: dto.ownerEmail,
            password: dto.ownerPassword,
            pin: dto.ownerPin,
          },
        },
        this.config.get('AUTH_PIN_PEPPER', { infer: true }),
      );
      // Todo negocio creado desde la plataforma empieza con 15 días de prueba gratis.
      await this.prisma.restaurant.update({
        where: { id: r.restaurantId },
        data: {
          plan: 'PRUEBA',
          paidUntil: new Date(Date.now() + TRIAL_DAYS * 86_400_000),
          sellerId: dto.sellerId ?? null,
        },
      });
      await this.audit(r.restaurantId, DomainEventType.RESTAURANTE_CREADO, admin, {
        via: 'plataforma',
        sellerId: dto.sellerId ?? null,
      });
      return {
        restaurantId: r.restaurantId,
        slug: r.slug,
        ownerEmail: r.ownerEmail,
        generatedPassword: r.generatedPassword,
        joinedExistingAccount: r.joinedExistingAccount,
      };
    } catch (e) {
      if (e instanceof ProvisioningError) {
        throw /Ya existe/.test(e.message)
          ? new ConflictException(e.message)
          : new BadRequestException(e.message);
      }
      throw e;
    }
  }

  /**
   * Contraseña olvidada de un dueño: se reemplaza por una temporal (las contraseñas están
   * cifradas y no se pueden recuperar) y se cierran sus sesiones abiertas.
   */
  /**
   * Soporte: el administrador entra al negocio como su dueño, sin su contraseña. Queda registrado
   * en el historial del negocio y la sesión dura lo de una sesión con PIN (horas, no días).
   */
  async enterAsOwner(
    restaurantId: string,
    admin: PlatformAdminContext,
  ): Promise<PlatformEnterResponse> {
    const r = await this.prisma.restaurant.findUnique({ where: { id: restaurantId } });
    if (!r) throw new NotFoundException('No se encontró el negocio.');
    if (r.suspendedAt) {
      throw new BadRequestException('El negocio está suspendido: reactívalo para entrar.');
    }
    const owner = await this.prisma.user.findFirst({
      where: { restaurantId, role: 'DUENO', active: true, deletedAt: null },
      orderBy: { createdAt: 'asc' },
    });
    if (!owner) throw new NotFoundException('Este negocio no tiene un dueño activo.');
    const user: AuthUser = {
      id: owner.id,
      name: owner.name,
      role: 'DUENO',
      restaurantId,
      deviceId: null,
    };
    const tokens = await this.tokens.issue(user, 'pin');
    await this.audit(restaurantId, DomainEventType.ACCESO_COMO_DUENO, admin, {
      ownerId: owner.id,
    });
    return {
      ...tokens,
      user,
      restaurantName: r.name,
      businessType: r.businessType === 'TIENDA' ? 'TIENDA' : 'RESTAURANTE',
    };
  }

  async resetOwnerPassword(
    userId: string,
    admin: PlatformAdminContext,
  ): Promise<PlatformResetPasswordResponse> {
    try {
      const r = await resetOwnerPassword(
        this.prisma,
        { userId },
        { via: 'plataforma', adminEmail: admin.email },
      );
      return {
        ownerName: r.userName,
        restaurantName: r.restaurantName,
        email: r.email,
        generatedPassword: r.generatedPassword!,
        sessionsClosed: r.sessionsClosed,
      };
    } catch (e) {
      if (e instanceof ProvisioningError) {
        throw /No se encontró/.test(e.message)
          ? new NotFoundException(e.message)
          : new BadRequestException(e.message);
      }
      throw e;
    }
  }

  /**
   * Suspende un restaurante: nadie puede entrar ni renovar su sesión, y se cierran sus pantallas
   * conectadas. Los datos se conservan. Una sesión ya abierta deja de funcionar a más tardar
   * cuando vence su token de acceso (15 min).
   */
  async suspend(id: string, reason: string, admin: PlatformAdminContext): Promise<void> {
    const r = await this.prisma.restaurant.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('No se encontró el restaurante.');
    if (r.suspendedAt) throw new ConflictException('El restaurante ya está suspendido.');
    await this.suspendNow(id, reason, admin);
  }

  /** Suspende sin más chequeos. admin null = automático (plan vencido sin pago). */
  async suspendNow(id: string, reason: string, admin: PlatformAdminContext | null): Promise<void> {
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.restaurant.update({
        where: { id },
        data: { suspendedAt: now, suspendedReason: reason },
      }),
      this.prisma.refreshToken.updateMany({
        where: { restaurantId: id, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);
    await this.audit(id, DomainEventType.RESTAURANTE_SUSPENDIDO, admin, {
      reason,
      ...(admin ? {} : { via: 'automatico' }),
    });
    this.realtime.disconnectRestaurant(
      id,
      'Este restaurante está suspendido. Comunícate con doGui para reactivarlo.',
    );
  }

  async reactivate(id: string, admin: PlatformAdminContext): Promise<void> {
    const r = await this.prisma.restaurant.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('No se encontró el restaurante.');
    if (r.archivedAt) throw new ConflictException('El negocio está archivado: restáuralo.');
    if (!r.suspendedAt) throw new ConflictException('El restaurante no está suspendido.');
    // Suspendido por plan vencido: reactivarlo a mano no serviría (el proceso lo vuelve a
    // suspender en minutos). Se reactiva registrando el pago o cambiando el vencimiento.
    if (
      r.suspendedReason === SUSPENSION_POR_PAGO &&
      r.paidUntil &&
      r.paidUntil.getTime() <= Date.now()
    ) {
      throw new BadRequestException(
        'Su plan está vencido: registra el pago o cambia el vencimiento para reactivarlo.',
      );
    }
    await this.prisma.restaurant.update({
      where: { id },
      data: { suspendedAt: null, suspendedReason: null },
    });
    await this.audit(id, DomainEventType.RESTAURANTE_REACTIVADO, admin, {});
  }

  /**
   * Archiva un negocio que ya no funciona: queda suspendido (nadie entra, se cierran sus
   * pantallas, su carta y su tienda online dejan de atender) y sale de la lista del panel.
   * Los datos se conservan y se puede restaurar.
   */
  async archive(id: string, admin: PlatformAdminContext): Promise<void> {
    const r = await this.prisma.restaurant.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('No se encontró el negocio.');
    if (r.archivedAt) throw new ConflictException('El negocio ya está archivado.');
    const issuer = await this.prisma.platformConfig.findFirst({
      where: { issuerRestaurantId: id },
    });
    if (issuer) {
      throw new BadRequestException(
        'Este negocio emite las facturas de doGui: elige otro en «Facturación» antes de archivarlo.',
      );
    }
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.restaurant.update({
        where: { id },
        data: { archivedAt: now, suspendedAt: now, suspendedReason: SUSPENSION_ARCHIVADO },
      }),
      this.prisma.refreshToken.updateMany({
        where: { restaurantId: id, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);
    // El motivo de una suspensión anterior queda en el historial (al restaurar no se repone).
    await this.audit(id, DomainEventType.RESTAURANTE_ARCHIVADO, admin, {
      previousSuspension: r.suspendedAt ? r.suspendedReason : null,
    });
    this.realtime.disconnectRestaurant(
      id,
      'Este negocio fue dado de baja. Comunícate con doGui si necesitas volver a usarlo.',
    );
  }

  /** Vuelve a la lista y se puede usar otra vez (si su plan está vencido, el cobro lo suspende). */
  async restore(id: string, admin: PlatformAdminContext): Promise<void> {
    const r = await this.prisma.restaurant.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('No se encontró el negocio.');
    if (!r.archivedAt) throw new ConflictException('El negocio no está archivado.');
    await this.prisma.restaurant.update({
      where: { id },
      data: { archivedAt: null, suspendedAt: null, suspendedReason: null },
    });
    await this.audit(id, DomainEventType.RESTAURANTE_RESTAURADO, admin, {});
  }

  /**
   * Borra para siempre un negocio archivado y todos sus datos (pedidos, ventas, carta, usuarios,
   * fotos). Solo si nunca pagó la suscripción: esos pagos son la contabilidad de doGui y las
   * comisiones de los vendedores, así que un cliente que pagó se queda archivado.
   */
  async remove(id: string, confirmName: string, admin: PlatformAdminContext): Promise<void> {
    const r = await this.prisma.restaurant.findUnique({
      where: { id },
      include: { _count: { select: { subscriptionPayments: true } } },
    });
    if (!r) throw new NotFoundException('No se encontró el negocio.');
    if (!r.archivedAt) {
      throw new BadRequestException('Primero archiva el negocio; luego podrás eliminarlo.');
    }
    if (r._count.subscriptionPayments > 0) {
      throw new BadRequestException(
        'Tiene pagos de suscripción registrados: se queda archivado para conservar tu contabilidad y las comisiones.',
      );
    }
    if (confirmName.trim() !== r.name.trim()) {
      throw new BadRequestException('Escribe el nombre exacto del negocio para confirmar.');
    }
    const issuer = await this.prisma.platformConfig.findFirst({
      where: { issuerRestaurantId: id },
    });
    if (issuer) {
      throw new BadRequestException(
        'Este negocio emite las facturas de doGui: no se puede eliminar.',
      );
    }
    this.realtime.disconnectRestaurant(id, 'Este negocio fue eliminado.');
    await deleteRestaurants(this.prisma, [id]);
    this.logger.warn(`Negocio eliminado: «${r.name}» (${r.slug}) por ${admin.email}`);
  }

  /** Queda en el historial del propio restaurante quién de la plataforma hizo el cambio. */
  private async audit(
    restaurantId: string,
    type: DomainEventType,
    admin: PlatformAdminContext | null,
    payload: object,
  ): Promise<void> {
    await this.prisma.domainEvent.create({
      data: {
        restaurantId,
        type,
        payload: { ...payload, adminId: admin?.id ?? null, adminEmail: admin?.email ?? null },
        actorId: null,
      },
    });
  }
}

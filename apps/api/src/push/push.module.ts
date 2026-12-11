import {
  Body,
  Controller,
  Delete,
  Get,
  Global,
  HttpCode,
  Injectable,
  Logger,
  Module,
  Post,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type AuthUser, type Role } from '@dogui/shared';
import { IsString, IsUrl, MaxLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import webpush from 'web-push';
import { CurrentUser } from '../auth/decorators';
import { type Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { requireRestaurantId } from '../tenancy/tenant-context';

/** Lo que muestra el celular. `url` es la pantalla que se abre al tocar el aviso. */
export interface PushMessage {
  title: string;
  body: string;
  url: string;
  /** Avisos con la misma etiqueta se reemplazan en vez de amontonarse. */
  tag?: string;
}

/** Un aviso viejo ya no sirve (el plato se enfrió, el pedido ya se atendió): 10 minutos. */
const TTL_SECONDS = 600;

/**
 * Avisos push (Web Push): llegan al celular aunque doGui esté cerrado o la pantalla bloqueada.
 * Cada navegador que activa los avisos queda guardado a nombre de quien inició sesión, con su
 * rol. Los envíos no bloquean la operación que los provoca: se lanzan en segundo plano y, si un
 * navegador ya no existe (410/404), se borra su suscripción.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  readonly publicKey: string;
  private readonly enabled: boolean;

  constructor(
    config: ConfigService<Env, true>,
    private readonly prisma: PrismaService,
  ) {
    this.publicKey = config.get('VAPID_PUBLIC_KEY', { infer: true });
    const privateKey = config.get('VAPID_PRIVATE_KEY', { infer: true });
    this.enabled = Boolean(this.publicKey && privateKey);
    if (this.enabled) {
      webpush.setVapidDetails('https://app.doguirest.com.co', this.publicKey, privateKey);
    }
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  /** Guarda (o pasa a esta persona) la suscripción de este navegador. */
  async subscribe(user: AuthUser, sub: PushSubscriptionDto): Promise<void> {
    // Sin el filtro por restaurante: el endpoint identifica al navegador, y si antes era de otro
    // negocio (el mismo celular usado en dos), ahora pasa a este.
    const data = {
      restaurantId: user.restaurantId,
      userId: user.id,
      role: user.role,
      deviceId: user.deviceId,
      p256dh: sub.keys.p256dh,
      auth: sub.keys.auth,
    };
    await this.prisma.pushSubscription.upsert({
      where: { endpoint: sub.endpoint },
      create: { endpoint: sub.endpoint, ...data },
      update: data,
    });
  }

  async unsubscribe(user: AuthUser, endpoint: string): Promise<void> {
    await this.prisma.pushSubscription.deleteMany({ where: { endpoint, userId: user.id } });
  }

  /** A las personas indicadas del restaurante actual (p. ej. el mesero de la mesa). */
  toUsers(userIds: string[], msg: PushMessage): void {
    if (!this.enabled || userIds.length === 0) return;
    const restaurantId = requireRestaurantId();
    this.dispatch({ restaurantId, userId: { in: userIds } }, msg);
  }

  /** A todos los que tienen alguno de estos roles en el restaurante actual. */
  toRoles(roles: Role[], msg: PushMessage): void {
    if (!this.enabled) return;
    const restaurantId = requireRestaurantId();
    this.dispatch({ restaurantId, role: { in: roles } }, msg);
  }

  private dispatch(
    where: { restaurantId: string; userId?: { in: string[] }; role?: { in: Role[] } },
    msg: PushMessage,
  ): void {
    void (async () => {
      const subs = await this.prisma.pushSubscription.findMany({
        where: { ...where, user: { active: true, deletedAt: null } },
      });
      const payload = JSON.stringify(msg);
      await Promise.all(
        subs.map(async (s) => {
          try {
            await webpush.sendNotification(
              { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
              payload,
              { TTL: TTL_SECONDS, urgency: 'high', topic: topicOf(msg.tag) },
            );
          } catch (e) {
            const status = (e as { statusCode?: number }).statusCode;
            if (status === 404 || status === 410) {
              await this.prisma.pushSubscription.deleteMany({ where: { id: s.id } });
            } else {
              this.logger.warn(`No se pudo enviar un aviso push (${status ?? 'sin respuesta'}).`);
            }
          }
        }),
      );
    })().catch((e: unknown) => this.logger.error('Error enviando avisos push', e as Error));
  }
}

/** El «topic» de Web Push admite hasta 32 caracteres URL-safe: reemplaza avisos pendientes. */
function topicOf(tag: string | undefined): string | undefined {
  if (!tag) return undefined;
  return tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || undefined;
}

class PushKeysDto {
  @IsString()
  @MaxLength(200)
  p256dh!: string;

  @IsString()
  @MaxLength(100)
  auth!: string;
}

export class PushSubscriptionDto {
  @IsUrl({ protocols: ['https'], require_tld: false })
  @MaxLength(1000)
  endpoint!: string;

  @ValidateNested()
  @Type(() => PushKeysDto)
  keys!: PushKeysDto;
}

class PushEndpointDto {
  @IsString()
  @MaxLength(1000)
  endpoint!: string;
}

/** Cualquier persona con sesión puede activar o quitar los avisos de su propio navegador. */
@Controller('push')
export class PushController {
  constructor(private readonly push: PushService) {}

  /** Clave pública con la que el navegador se suscribe (null = avisos push no configurados). */
  @Get('key')
  key(): { publicKey: string | null } {
    return { publicKey: this.push.isEnabled ? this.push.publicKey : null };
  }

  @Post('subscription')
  @HttpCode(204)
  async subscribe(@CurrentUser() user: AuthUser, @Body() body: PushSubscriptionDto): Promise<void> {
    if (!this.push.isEnabled) {
      throw new ServiceUnavailableException('Los avisos al celular no están configurados.');
    }
    await this.push.subscribe(user, body);
  }

  @Delete('subscription')
  @HttpCode(204)
  async unsubscribe(@CurrentUser() user: AuthUser, @Body() body: PushEndpointDto): Promise<void> {
    await this.push.unsubscribe(user, body.endpoint);
  }
}

@Global()
@Module({
  controllers: [PushController],
  providers: [PushService],
  exports: [PushService],
})
export class PushModule {}

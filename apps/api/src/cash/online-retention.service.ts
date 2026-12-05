import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ONLINE_ORDER_RETENTION_DAYS } from '@dogui/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ANON_NAME, ANON_PHONE } from './customer-privacy.service';

const EVERY_MS = 6 * 3600_000;

/**
 * Limpieza automática (política de privacidad): a los 60 días sin cambios, los pedidos online
 * (restaurante y tienda) pierden nombre, celular, correo, dirección, punto de entrega y notas.
 * Se conservan número, fechas, productos y montos (registro contable). Corre al iniciar y cada
 * 6 horas, para todos los negocios.
 */
@Injectable()
export class OnlineRetentionService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(OnlineRetentionService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly prisma: PrismaService) {}

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test') return;
    const run = () =>
      void this.purge().catch((e: unknown) => this.logger.error('Limpieza de pedidos falló', e));
    setTimeout(run, 60_000).unref();
    this.timer = setInterval(run, EVERY_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Anonimiza los pedidos online viejos. Devuelve cuántos de cada tipo. */
  async purge(now = new Date()): Promise<{ webOrders: number; storeOrders: number }> {
    const cutoff = new Date(now.getTime() - ONLINE_ORDER_RETENTION_DAYS * 24 * 3600_000);
    const old = { updatedAt: { lt: cutoff }, phone: { not: ANON_PHONE } };
    const result = await this.prisma.$transaction(async (tx) => {
      const webs = await tx.webOrder.findMany({ where: old, select: { orderId: true } });
      const w = await tx.webOrder.updateMany({
        where: old,
        data: {
          customerName: ANON_NAME,
          phone: ANON_PHONE,
          address: null,
          reference: null,
          destLat: null,
          destLng: null,
          notes: null,
        },
      });
      const orderIds = webs.map((x) => x.orderId).filter((id): id is string => !!id);
      if (orderIds.length > 0) {
        // El pedido interno lleva el nombre del cliente en «a nombre de».
        await tx.order.updateMany({
          where: { id: { in: orderIds } },
          data: { guestName: 'Pedido online' },
        });
      }
      const s = await tx.storeOrder.updateMany({
        where: old,
        data: {
          customerName: ANON_NAME,
          phone: ANON_PHONE,
          email: null,
          address: null,
          reference: null,
          destLat: null,
          destLng: null,
          notes: null,
        },
      });
      // Apartados pedidos desde la tienda online (el apartado que se creó es registro de la tienda).
      const a = await tx.layawayRequest.updateMany({
        where: old,
        data: { customerName: ANON_NAME, phone: ANON_PHONE, notes: null },
      });
      return { webOrders: w.count, storeOrders: s.count + a.count };
    });
    if (result.webOrders + result.storeOrders > 0) {
      this.logger.log(
        `Anonimizados por antigüedad: ${result.webOrders} pedidos de restaurante, ${result.storeOrders} de tienda.`,
      );
    }
    return result;
  }
}

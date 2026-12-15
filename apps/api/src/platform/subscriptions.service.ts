import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import {
  commissionFor,
  DomainEventType,
  extendPaidUntil,
  formatCents,
  type PaidPlan,
  PLAN_LABELS,
  planCharge,
  PRIVACY_CONTACT_EMAIL,
  type RegisterPaymentRequest,
  type RegisterPaymentResponse,
  REMINDER_DAYS,
  type SubscriptionPaymentDto,
  subscriptionOf,
  SUSPENSION_POR_PAGO,
  TIMEZONE,
} from '@dogui/shared';
import { type ElectronicDoc, type SubscriptionPayment } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { Mailer } from '../sri/mailer';
import { type PlatformAdminContext } from './platform-auth';
import { PlatformService } from './platform.service';
import { buyerOf, SubscriptionInvoicesService, toInvoiceDto } from './subscription-invoices';

const DAY_MS = 86_400_000;
const EVERY_MS = 30 * 60_000;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const fecha = (d: Date) =>
  new Intl.DateTimeFormat('es-EC', { dateStyle: 'long', timeZone: TIMEZONE }).format(d);

function toPaymentDto(
  p: SubscriptionPayment & { electronic?: ElectronicDoc | null },
): SubscriptionPaymentDto {
  return {
    id: p.id,
    plan: p.plan as PaidPlan,
    baseCents: p.baseCents,
    ivaCents: p.ivaCents,
    totalCents: p.totalCents,
    periodStart: p.periodStart.toISOString(),
    periodEnd: p.periodEnd.toISOString(),
    method: p.method as SubscriptionPaymentDto['method'],
    reference: p.reference,
    note: p.note,
    adminEmail: p.adminEmail,
    commissionCents: p.commissionCents,
    invoice: toInvoiceDto(p.electronic),
    createdAt: p.createdAt.toISOString(),
  };
}

/**
 * Suscripción de cada negocio a doGui: pagos que registra el administrador, vencimiento, y un
 * proceso cada 30 minutos que suspende los negocios vencidos y avisa por correo a los dueños
 * 5 días antes. Un negocio sin plan (plan null) nunca se suspende solo.
 */
@Injectable()
export class SubscriptionsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(SubscriptionsService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly platform: PlatformService,
    private readonly mailer: Mailer,
    private readonly invoices: SubscriptionInvoicesService,
  ) {}

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.tick(), EVERY_MS);
    this.timer.unref();
    setTimeout(() => void this.tick(), 60_000).unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async listPayments(restaurantId: string): Promise<SubscriptionPaymentDto[]> {
    await this.find(restaurantId);
    const rows = await this.prisma.subscriptionPayment.findMany({
      where: { restaurantId },
      orderBy: { createdAt: 'desc' },
      include: { electronic: true },
    });
    return rows.map(toPaymentDto);
  }

  /**
   * Registra un pago: extiende el vencimiento un mes o un año (desde el vencimiento actual si aún
   * no pasó) y, si el negocio estaba suspendido por falta de pago, lo reactiva.
   */
  async registerPayment(
    restaurantId: string,
    dto: RegisterPaymentRequest,
    admin: PlatformAdminContext,
    now = new Date(),
  ): Promise<RegisterPaymentResponse> {
    const r = await this.find(restaurantId);
    const { start, end } = extendPaidUntil(r.paidUntil, dto.plan, now);
    const charge = planCharge(dto.plan);
    // Comisión del vendedor actual del negocio, según los meses que ya había pagado.
    const before = await this.prisma.subscriptionPayment.groupBy({
      by: ['plan'],
      where: { restaurantId },
      _count: { _all: true },
    });
    const paidMonthsBefore = before.reduce(
      (sum, b) => sum + b._count._all * (b.plan === 'ANUAL' ? 12 : 1),
      0,
    );
    const commission = r.sellerId
      ? commissionFor(dto.plan, paidMonthsBefore)
      : { kind: null, cents: 0 };
    const reactivate = !!r.suspendedAt && r.suspendedReason === SUSPENSION_POR_PAGO;
    // Comprador de la factura de doGui: el negocio, con el correo de su dueño.
    const owner = await this.prisma.user.findFirst({
      where: {
        restaurantId,
        role: 'DUENO',
        active: true,
        deletedAt: null,
        accountId: { not: null },
      },
      orderBy: { createdAt: 'asc' },
      select: { account: { select: { email: true } } },
    });

    const [payment, updated] = await this.prisma.$transaction([
      this.prisma.subscriptionPayment.create({
        data: {
          restaurantId,
          plan: dto.plan,
          ...charge,
          periodStart: start,
          periodEnd: end,
          method: dto.method,
          reference: dto.reference?.trim() || null,
          note: dto.note?.trim() || null,
          adminEmail: admin.email,
          sellerId: r.sellerId,
          commissionKind: commission.kind,
          commissionCents: commission.cents,
          ...buyerOf(r, owner?.account?.email ?? null),
        },
      }),
      this.prisma.restaurant.update({
        where: { id: restaurantId },
        data: {
          plan: dto.plan,
          paidUntil: end,
          reminderSentFor: null,
          ...(reactivate ? { suspendedAt: null, suspendedReason: null } : {}),
        },
      }),
      this.prisma.domainEvent.create({
        data: {
          restaurantId,
          type: DomainEventType.SUSCRIPCION_PAGADA,
          payload: {
            plan: dto.plan,
            totalCents: charge.totalCents,
            paidUntil: end.toISOString(),
            method: dto.method,
            adminId: admin.id,
            adminEmail: admin.email,
          },
          actorId: null,
        },
      }),
      ...(reactivate
        ? [
            this.prisma.domainEvent.create({
              data: {
                restaurantId,
                type: DomainEventType.RESTAURANTE_REACTIVADO,
                payload: { via: 'pago', adminId: admin.id, adminEmail: admin.email },
                actorId: null,
              },
            }),
          ]
        : []),
    ]);
    // La factura se emite después del pago: si falla, el pago queda registrado igual.
    const invoiceNotice = await this.invoices.issueSafely(payment.id);
    const withDoc = await this.prisma.subscriptionPayment.findUniqueOrThrow({
      where: { id: payment.id },
      include: { electronic: true },
    });
    return {
      payment: toPaymentDto(withDoc),
      subscription: subscriptionOf(updated.plan, updated.paidUntil, now),
      reactivated: reactivate,
      invoiceNotice,
    };
  }

  /**
   * Vencimiento a mano: una fecha (fin de ese día en Ecuador; cortesía o prueba más larga) o null
   * para quitar el plan (el negocio ya no se suspende solo). Si estaba suspendido por falta de pago
   * y la fecha nueva es futura, se reactiva.
   */
  async setPaidUntil(
    restaurantId: string,
    day: string | null,
    admin: PlatformAdminContext,
    now = new Date(),
  ) {
    const r = await this.find(restaurantId);
    let paidUntil: Date | null = null;
    if (day !== null) {
      paidUntil = new Date(`${day}T23:59:59.999-05:00`);
      if (Number.isNaN(paidUntil.getTime())) throw new BadRequestException('Fecha no válida.');
    }
    const plan = paidUntil ? (r.plan ?? 'PRUEBA') : null;
    const reactivate =
      !!r.suspendedAt &&
      r.suspendedReason === SUSPENSION_POR_PAGO &&
      (paidUntil === null || paidUntil.getTime() > now.getTime());
    const [updated] = await this.prisma.$transaction([
      this.prisma.restaurant.update({
        where: { id: restaurantId },
        data: {
          plan,
          paidUntil,
          reminderSentFor: null,
          ...(reactivate ? { suspendedAt: null, suspendedReason: null } : {}),
        },
      }),
      this.prisma.domainEvent.create({
        data: {
          restaurantId,
          type: DomainEventType.SUSCRIPCION_AJUSTADA,
          payload: {
            paidUntil: paidUntil?.toISOString() ?? null,
            before: r.paidUntil?.toISOString() ?? null,
            adminId: admin.id,
            adminEmail: admin.email,
          },
          actorId: null,
        },
      }),
    ]);
    return {
      subscription: subscriptionOf(updated.plan, updated.paidUntil, now),
      reactivated: reactivate,
    };
  }

  /** Lo que hace el proceso periódico. Público para las pruebas. */
  async tick(now = new Date()): Promise<{ suspended: number; reminded: number }> {
    if (this.running) return { suspended: 0, reminded: 0 };
    this.running = true;
    try {
      const suspended = await this.suspendExpired(now);
      const reminded = await this.remind(now);
      return { suspended, reminded };
    } catch (e) {
      this.logger.error('Revisión de suscripciones falló', e);
      return { suspended: 0, reminded: 0 };
    } finally {
      this.running = false;
    }
  }

  private async suspendExpired(now: Date): Promise<number> {
    const due = await this.prisma.restaurant.findMany({
      where: { plan: { not: null }, paidUntil: { lte: now }, suspendedAt: null },
      select: { id: true, name: true },
    });
    for (const r of due) {
      await this.platform.suspendNow(r.id, SUSPENSION_POR_PAGO, null);
      this.logger.log(`Suspendido por falta de pago: ${r.name}`);
    }
    return due.length;
  }

  private async remind(now: Date): Promise<number> {
    const soon = await this.prisma.restaurant.findMany({
      where: {
        plan: { not: null },
        suspendedAt: null,
        paidUntil: { gt: now, lte: new Date(now.getTime() + REMINDER_DAYS * DAY_MS) },
      },
      include: {
        users: {
          where: { role: 'DUENO', active: true, deletedAt: null, accountId: { not: null } },
          select: { name: true, account: { select: { email: true } } },
        },
      },
    });
    let sent = 0;
    for (const r of soon) {
      if (r.reminderSentFor && r.reminderSentFor.getTime() === r.paidUntil!.getTime()) continue;
      if (this.mailer.configured()) {
        try {
          for (const u of r.users) {
            await this.mailer.send({
              to: u.account!.email,
              toName: u.name,
              fromName: 'doGui',
              subject: `Tu plan de doGui vence el ${fecha(r.paidUntil!)}`,
              html: reminderHtml(r.name, u.name, r.plan!, r.paidUntil!),
            });
          }
        } catch (e) {
          // Se reintenta en la próxima vuelta (no se marca como avisado).
          this.logger.warn(`No se pudo avisar el vencimiento de ${r.name}: ${String(e)}`);
          continue;
        }
      }
      // Sin correo configurado igual se marca: el dueño ve el aviso dentro de la app.
      await this.prisma.restaurant.update({
        where: { id: r.id },
        data: { reminderSentFor: r.paidUntil },
      });
      sent++;
    }
    return sent;
  }

  private async find(id: string) {
    const r = await this.prisma.restaurant.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('No se encontró el negocio.');
    return r;
  }
}

function reminderHtml(business: string, owner: string, plan: string, until: Date): string {
  const trial = plan === 'PRUEBA';
  const mensual = planCharge('MENSUAL');
  const anual = planCharge('ANUAL');
  return `<div style="font-family:Arial,sans-serif;font-size:15px;color:#1e293b;max-width:520px">
<p>Hola, ${esc(owner)}:</p>
<p>${trial ? 'La prueba gratis' : `El plan ${esc(PLAN_LABELS[plan as PaidPlan] ?? '').toLowerCase()}`} de doGui para <b>${esc(business)}</b> vence el <b>${fecha(until)}</b>.</p>
<p>Para seguir usándolo sin interrupciones, renueva antes de esa fecha:</p>
<ul>
<li>Mensual: ${formatCents(mensual.baseCents)} + IVA = <b>${formatCents(mensual.totalCents)}</b></li>
<li>Anual (2 meses gratis): ${formatCents(anual.baseCents)} + IVA = <b>${formatCents(anual.totalCents)}</b></li>
</ul>
<p>Si no se renueva, el sistema se pausa ese día. Tus datos se conservan y vuelve a funcionar apenas se registre el pago.</p>
<p>Para pagar o si tienes dudas, escríbenos a <a href="mailto:${PRIVACY_CONTACT_EMAIL}">${PRIVACY_CONTACT_EMAIL}</a>.</p>
<p>Gracias por usar doGui.</p>
</div>`;
}

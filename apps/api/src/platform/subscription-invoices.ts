import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { type BillingIssuerDto, formatCents, type SubscriptionInvoiceDto } from '@dogui/shared';
import { type ElectronicDoc, type Restaurant } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { DatosError, emisorDe } from '../sri/datos';
import { ambienteActivo, registrarComprobante } from '../sri/emision';
import { ridePdf } from '../sri/ride';

const CONFIG_ID = 'main';

export function toInvoiceDto(d: ElectronicDoc | null | undefined): SubscriptionInvoiceDto | null {
  if (!d) return null;
  return {
    docId: d.id,
    number: d.number,
    status: d.status,
    environment: d.environment === 'PRODUCCION' ? 'PRODUCCION' : 'PRUEBAS',
    authorizedAt: d.authorizedAt?.toISOString() ?? null,
    emailedAt: d.emailedAt?.toISOString() ?? null,
    emailTo: d.emailTo,
  };
}

/** Comprador de la factura de doGui a partir de los datos del negocio que paga. */
export function buyerOf(
  r: Pick<Restaurant, 'ruc' | 'legalName' | 'name'>,
  ownerEmail: string | null,
): {
  buyerIdType: string;
  buyerIdNumber: string | null;
  buyerName: string;
  buyerEmail: string | null;
} {
  const ruc = (r.ruc ?? '').trim();
  const name = (r.legalName || r.name).trim();
  if (/^\d{10}001$/.test(ruc)) {
    return { buyerIdType: 'RUC', buyerIdNumber: ruc, buyerName: name, buyerEmail: ownerEmail };
  }
  if (/^\d{10}$/.test(ruc)) {
    return { buyerIdType: 'CEDULA', buyerIdNumber: ruc, buyerName: name, buyerEmail: ownerEmail };
  }
  return {
    buyerIdType: 'CONSUMIDOR_FINAL',
    buyerIdNumber: null,
    buyerName: name,
    buyerEmail: ownerEmail,
  };
}

/**
 * Factura electrónica de doGui por cada pago de suscripción. El emisor es una cuenta de negocio
 * de doGui elegida en la plataforma (con su RUC y su firma configurados en Administración → SRI);
 * la factura sigue el mismo camino que las demás: se firma, va al SRI y el PDF llega al correo
 * del dueño cuando la autorizan.
 */
@Injectable()
export class SubscriptionInvoicesService {
  private readonly logger = new Logger(SubscriptionInvoicesService.name);

  constructor(private readonly prisma: PrismaService) {}

  async issuerStatus(): Promise<BillingIssuerDto> {
    const cfg = await this.prisma.platformConfig.findUnique({
      where: { id: CONFIG_ID },
      include: { issuer: { include: { sriSettings: true } } },
    });
    const r = cfg?.issuer;
    if (!r) return { issuer: null };
    const problems: string[] = [];
    try {
      emisorDe(r);
    } catch (e) {
      if (e instanceof DatosError) problems.push(e.message);
      else throw e;
    }
    const s = r.sriSettings;
    if (!s?.certP12) problems.push('Falta subir la firma electrónica (.p12).');
    if (!s || (s.environment !== 'PRUEBAS' && s.environment !== 'PRODUCCION')) {
      problems.push('La facturación electrónica está apagada.');
    }
    return {
      issuer: {
        id: r.id,
        name: r.name,
        ruc: r.ruc,
        environment: s?.environment ?? 'APAGADO',
        hasCert: !!s?.certP12,
        problems,
      },
    };
  }

  async setIssuer(restaurantId: string | null): Promise<BillingIssuerDto> {
    if (restaurantId) {
      const r = await this.prisma.restaurant.findUnique({ where: { id: restaurantId } });
      if (!r) throw new NotFoundException('No se encontró el negocio.');
    }
    await this.prisma.platformConfig.upsert({
      where: { id: CONFIG_ID },
      create: { id: CONFIG_ID, issuerRestaurantId: restaurantId },
      update: { issuerRestaurantId: restaurantId },
    });
    return this.issuerStatus();
  }

  /**
   * Emite la factura de un pago (si aún no la tiene). Devuelve null si quedó emitida, o el motivo
   * por el que no se pudo (sin emisor, emisor sin firma, comprador sin RUC en un monto alto…).
   */
  async issue(paymentId: string): Promise<string | null> {
    const p = await this.prisma.subscriptionPayment.findUnique({
      where: { id: paymentId },
      include: { electronic: true },
    });
    if (!p) throw new NotFoundException('No se encontró el pago.');
    if (p.electronic) return null;
    const cfg = await this.prisma.platformConfig.findUnique({ where: { id: CONFIG_ID } });
    if (!cfg?.issuerRestaurantId) {
      return 'No se emitió factura: elige en la plataforma la cuenta de doGui que factura.';
    }
    if (cfg.issuerRestaurantId === p.restaurantId) {
      return 'No se emitió factura: es la propia cuenta de doGui.';
    }
    const issuer = await this.prisma.restaurant.findUniqueOrThrow({
      where: { id: cfg.issuerRestaurantId },
    });
    try {
      emisorDe(issuer);
    } catch (e) {
      if (e instanceof DatosError) return `No se emitió factura: ${e.message}`;
      throw e;
    }
    if (!(await ambienteActivo(this.prisma, issuer.id))) {
      return 'No se emitió factura: la cuenta de doGui no tiene la firma o la facturación activa.';
    }
    if (p.buyerIdType === 'CONSUMIDOR_FINAL' && p.totalCents > issuer.consumidorFinalLimitCents) {
      return (
        'No se emitió factura: el negocio no tiene RUC ni cédula y el pago supera ' +
        `${formatCents(issuer.consumidorFinalLimitCents)}. Agrega su RUC y vuelve a emitirla.`
      );
    }
    await this.prisma.$transaction(async (tx) => {
      const r = await tx.restaurant.update({
        where: { id: issuer.id },
        data: { invoiceSeq: { increment: 1 } },
      });
      const number = `${r.invoiceEstablishment}-${r.invoiceEmissionPoint}-${String(r.invoiceSeq).padStart(9, '0')}`;
      await registrarComprobante(tx, r, {
        kind: 'FACTURA',
        number,
        sequential: r.invoiceSeq,
        issuedAt: new Date(),
        subscriptionPaymentId: p.id,
      });
    });
    return null;
  }

  /**
   * Vuelve a emitir la factura de un pago que no la tiene (p. ej. después de configurar el emisor
   * o de agregar el RUC del negocio). Actualiza el comprador con los datos actuales del negocio.
   */
  async reissue(paymentId: string): Promise<string | null> {
    const p = await this.prisma.subscriptionPayment.findUnique({
      where: { id: paymentId },
      include: {
        electronic: true,
        restaurant: {
          include: {
            users: {
              where: { role: 'DUENO', active: true, deletedAt: null, accountId: { not: null } },
              orderBy: { createdAt: 'asc' },
              take: 1,
              select: { account: { select: { email: true } } },
            },
          },
        },
      },
    });
    if (!p) throw new NotFoundException('No se encontró el pago.');
    if (p.electronic) throw new BadRequestException('Este pago ya tiene su factura.');
    await this.prisma.subscriptionPayment.update({
      where: { id: p.id },
      data: buyerOf(p.restaurant, p.restaurant.users[0]?.account?.email ?? null),
    });
    return this.issue(p.id);
  }

  /** RIDE (PDF) de la factura de un pago. */
  async pdf(paymentId: string): Promise<{ fileName: string; base64: string }> {
    const d = await this.prisma.electronicDoc.findUnique({
      where: { subscriptionPaymentId: paymentId },
      include: { restaurant: { select: { timezone: true } } },
    });
    if (!d?.signedXml) throw new NotFoundException('La factura aún no está firmada.');
    const pdf = await ridePdf({
      signedXml: d.signedXml,
      status: d.status,
      authorizationNumber: d.authorizationNumber,
      authorizedAt: d.authorizedAt,
      timeZone: d.restaurant.timezone,
    });
    return { fileName: `factura-${d.number}.pdf`, base64: pdf.toString('base64') };
  }

  /** Para registrar en el log sin romper el pago si algo falla al emitir. */
  async issueSafely(paymentId: string): Promise<string | null> {
    try {
      return await this.issue(paymentId);
    } catch (e) {
      this.logger.error('No se pudo emitir la factura de la suscripción', e);
      return 'No se pudo emitir la factura. Intenta de nuevo con «Emitir factura».';
    }
  }
}

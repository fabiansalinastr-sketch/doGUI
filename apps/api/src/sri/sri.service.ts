import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  type ElectronicDocDto,
  type ElectronicDocStatus,
  type ElectronicInfoDto,
  type SriEnvironment,
  type SriMessageDto,
  type SriSeriesDto,
  type SriSettingsDto,
} from '@dogui/shared';
import { type ElectronicDoc, type Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { requireRestaurantId } from '../tenancy/tenant-context';
import { TenantPrismaService } from '../tenancy/tenant-prisma.service';
import { certKeyConfigured, CertKeyMissingError, encrypt, encryptText } from './cert-crypto';
import { claveAcceso, type Ambiente } from './comprobantes';
import { DatosError, emisorDe } from './datos';
import { FirmaError, leerP12 } from './firma';
import { SriWorker } from './sri.worker';
import { xmlParaCliente } from './factura-email';
import { Mailer } from './mailer';
import { ridePdf } from './ride';

const PROBLEMS: ElectronicDocStatus[] = ['DEVUELTA', 'NO_AUTORIZADO', 'ERROR'];

export function electronicInfo(d: ElectronicDoc | null | undefined): ElectronicInfoDto | null {
  if (!d) return null;
  return {
    accessKey: d.accessKey,
    environment: d.environment as Ambiente,
    status: d.status as ElectronicDocStatus,
    authorizationNumber: d.authorizationNumber,
    authorizedAt: d.authorizedAt?.toISOString() ?? null,
  };
}

@Injectable()
export class SriService {
  constructor(
    private readonly tp: TenantPrismaService,
    private readonly worker: SriWorker,
    private readonly mailer: Mailer,
    private readonly prisma: PrismaService,
  ) {}

  private async missing(): Promise<string[]> {
    const r = await this.tp.db.restaurant.findUniqueOrThrow({
      where: { id: requireRestaurantId() },
    });
    try {
      emisorDe(r);
      return [];
    } catch (e) {
      if (e instanceof DatosError) {
        return e.message
          .replace(/^Faltan datos del negocio: /, '')
          .replace(/\.$/, '')
          .split(', ');
      }
      throw e;
    }
  }

  async settings(): Promise<SriSettingsDto> {
    const s = await this.tp.db.sriSettings.findUnique({
      where: { restaurantId: requireRestaurantId() },
    });
    const problems = await this.tp.db.electronicDoc.count({ where: { status: { in: PROBLEMS } } });
    const r = await this.tp.db.restaurant.findUniqueOrThrow({
      where: { id: requireRestaurantId() },
      select: {
        invoiceEstablishment: true,
        invoiceEmissionPoint: true,
        invoiceSeq: true,
        creditNoteSeq: true,
      },
    });
    return {
      environment: (s?.environment ?? 'APAGADO') as SriEnvironment,
      cert:
        s?.certP12 && s.certSubject
          ? {
              subject: s.certSubject,
              issuer: s.certIssuer,
              validFrom: s.certValidFrom?.toISOString() ?? null,
              expiresAt: s.certExpiresAt?.toISOString() ?? null,
            }
          : null,
      missing: await this.missing(),
      keyConfigured: certKeyConfigured(),
      mailConfigured: this.mailer.configured(),
      problems,
      series: {
        establishment: r.invoiceEstablishment,
        emissionPoint: r.invoiceEmissionPoint,
        nextInvoice: r.invoiceSeq + 1,
        nextCreditNote: r.creditNoteSeq + 1,
      },
    };
  }

  /**
   * Serie de los comprobantes del local (establecimiento y punto de emisión que asignó el SRI) y
   * desde qué número sigue, por si el negocio ya facturaba con otro sistema. Dos locales con el
   * mismo RUC no pueden compartir serie (el SRI rechazaría los números repetidos), y un número no
   * puede volver a uno ya usado en esa serie.
   */
  async setSeries(s: SriSeriesDto): Promise<SriSettingsDto> {
    const restaurantId = requireRestaurantId();
    const prefix = `${s.establishment}-${s.emissionPoint}-`;
    await this.tp.db.$transaction(async (tx) => {
      const r = await tx.restaurant.findUniqueOrThrow({
        where: { id: restaurantId },
        select: { ruc: true },
      });
      if (r.ruc) {
        // Otros negocios de la plataforma con el mismo RUC (sin el filtro por restaurante).
        const twin = await this.prisma.restaurant.findFirst({
          where: {
            id: { not: restaurantId },
            ruc: r.ruc,
            invoiceEstablishment: s.establishment,
            invoiceEmissionPoint: s.emissionPoint,
          },
          select: { name: true },
        });
        if (twin) {
          throw new ConflictException(
            `«${twin.name}» tiene el mismo RUC y ya usa la serie ${s.establishment}-${s.emissionPoint}. ` +
              'Cada local debe tener su propio establecimiento o punto de emisión.',
          );
        }
      }
      const where = { number: { startsWith: prefix } };
      const [inv, sale, fact, cn, nc] = await Promise.all([
        tx.invoice.aggregate({ where, _max: { sequential: true } }),
        tx.sale.aggregate({ where, _max: { sequential: true } }),
        tx.electronicDoc.aggregate({
          where: { ...where, kind: 'FACTURA' },
          _max: { sequential: true },
        }),
        tx.creditNote.aggregate({ where, _max: { sequential: true } }),
        tx.electronicDoc.aggregate({
          where: { ...where, kind: 'NOTA_CREDITO' },
          _max: { sequential: true },
        }),
      ]);
      const usedInvoice = Math.max(
        inv._max.sequential ?? 0,
        sale._max.sequential ?? 0,
        fact._max.sequential ?? 0,
      );
      const usedCredit = Math.max(cn._max.sequential ?? 0, nc._max.sequential ?? 0);
      if (s.nextInvoice <= usedInvoice) {
        throw new BadRequestException(
          `En la serie ${prefix.slice(0, -1)} ya se usó la factura ${usedInvoice}: ` +
            `el próximo número debe ser ${usedInvoice + 1} o mayor.`,
        );
      }
      if (s.nextCreditNote <= usedCredit) {
        throw new BadRequestException(
          `En la serie ${prefix.slice(0, -1)} ya se usó la nota de crédito ${usedCredit}: ` +
            `el próximo número debe ser ${usedCredit + 1} o mayor.`,
        );
      }
      await tx.restaurant.update({
        where: { id: restaurantId },
        data: {
          invoiceEstablishment: s.establishment,
          invoiceEmissionPoint: s.emissionPoint,
          invoiceSeq: s.nextInvoice - 1,
          creditNoteSeq: s.nextCreditNote - 1,
        },
      });
    });
    return this.settings();
  }

  async uploadCertificate(p12Base64: string, password: string): Promise<SriSettingsDto> {
    const buf = Buffer.from(p12Base64, 'base64');
    if (buf.length < 100 || buf.length > 100_000) {
      throw new BadRequestException('El archivo no parece una firma electrónica (.p12).');
    }
    let info;
    try {
      info = leerP12(buf, password);
    } catch (e) {
      if (e instanceof FirmaError) throw new BadRequestException(e.message);
      throw e;
    }
    if (info.notAfter < new Date()) {
      throw new BadRequestException('Esta firma electrónica ya caducó.');
    }
    let data;
    try {
      data = {
        certP12: encrypt(buf),
        certPassword: encryptText(password),
        certSubject: info.subject,
        certIssuer: info.issuerName.slice(0, 300),
        certSerial: info.serialDecimal,
        certValidFrom: info.notBefore,
        certExpiresAt: info.notAfter,
      };
    } catch (e) {
      if (e instanceof CertKeyMissingError) throw new ServiceUnavailableException(e.message);
      throw e;
    }
    const restaurantId = requireRestaurantId();
    await this.tp.db.sriSettings.upsert({
      where: { restaurantId },
      create: { restaurantId, ...data },
      update: data,
    });
    // Comprobantes que fallaron por falta de firma: se reintentan con la nueva.
    await this.tp.db.electronicDoc.updateMany({
      where: { status: 'ERROR', signedXml: null },
      data: { status: 'PENDIENTE', nextAttemptAt: new Date() },
    });
    this.worker.kick();
    return this.settings();
  }

  async removeCertificate(): Promise<SriSettingsDto> {
    const restaurantId = requireRestaurantId();
    await this.tp.db.sriSettings.updateMany({
      where: { restaurantId },
      data: {
        environment: 'APAGADO',
        certP12: null,
        certPassword: null,
        certSubject: null,
        certIssuer: null,
        certSerial: null,
        certValidFrom: null,
        certExpiresAt: null,
      },
    });
    return this.settings();
  }

  async setEnvironment(environment: SriEnvironment): Promise<SriSettingsDto> {
    const restaurantId = requireRestaurantId();
    if (environment !== 'APAGADO') {
      const s = await this.tp.db.sriSettings.findUnique({ where: { restaurantId } });
      if (!s?.certP12) throw new ConflictException('Primero sube la firma electrónica (.p12).');
      if (s.certExpiresAt && s.certExpiresAt < new Date()) {
        throw new ConflictException('La firma electrónica caducó: sube la renovada.');
      }
      const faltan = await this.missing();
      if (faltan.length) {
        throw new ConflictException(`Completa en Ajustes: ${faltan.join(', ')}.`);
      }
    }
    await this.tp.db.sriSettings.upsert({
      where: { restaurantId },
      create: { restaurantId, environment },
      update: { environment },
    });
    return this.settings();
  }

  async list(filter?: string): Promise<ElectronicDocDto[]> {
    const where: Prisma.ElectronicDocWhereInput =
      filter === 'problemas'
        ? { status: { in: PROBLEMS } }
        : filter === 'pendientes'
          ? { status: { in: ['PENDIENTE', 'RECIBIDA'] } }
          : {};
    const rows = await this.tp.db.electronicDoc.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        invoice: {
          select: { customerName: true, aNombreDe: true, bill: { select: { totalCents: true } } },
        },
        creditNote: { select: { amountCents: true, invoice: { select: { customerName: true } } } },
        sale: { select: { customerName: true, totalCents: true } },
        voidSale: { select: { customerName: true, totalCents: true } },
        subscriptionPayment: { select: { buyerName: true, totalCents: true } },
      },
    });
    return rows.map((d) => ({
      id: d.id,
      kind: d.kind as 'FACTURA' | 'NOTA_CREDITO',
      number: d.number,
      accessKey: d.accessKey,
      environment: d.environment as Ambiente,
      status: d.status as ElectronicDocStatus,
      messages: Array.isArray(d.messages) ? (d.messages as unknown as SriMessageDto[]) : [],
      authorizationNumber: d.authorizationNumber,
      authorizedAt: d.authorizedAt?.toISOString() ?? null,
      issuedAt: d.issuedAt.toISOString(),
      attempts: d.attempts,
      emailedAt: d.emailedAt?.toISOString() ?? null,
      emailTo: d.emailTo,
      emailError: d.emailError,
      customerName:
        d.invoice?.customerName ??
        d.creditNote?.invoice.customerName ??
        d.sale?.customerName ??
        d.voidSale?.customerName ??
        d.subscriptionPayment?.buyerName ??
        null,
      totalCents:
        d.invoice?.bill.totalCents ??
        d.creditNote?.amountCents ??
        d.sale?.totalCents ??
        d.voidSale?.totalCents ??
        d.subscriptionPayment?.totalCents ??
        null,
    }));
  }

  /** Reenvía un comprobante rechazado (después de corregir los datos o la firma). */
  async retry(id: string): Promise<{ ok: true }> {
    const d = await this.tp.db.electronicDoc.findUnique({ where: { id } });
    if (!d) throw new NotFoundException('No se encontró el comprobante.');
    if (!PROBLEMS.includes(d.status as ElectronicDocStatus) && d.status !== 'PENDIENTE') {
      throw new ConflictException('Este comprobante no necesita reenviarse.');
    }
    const data: Prisma.ElectronicDocUpdateInput = {
      status: 'PENDIENTE',
      signedXml: null,
      nextAttemptAt: new Date(),
    };
    // Si el SRI nunca lo registró, la clave se rehace con los datos actuales (p. ej. el RUC).
    if (d.status === 'DEVUELTA' || d.status === 'ERROR') {
      const r = await this.tp.db.restaurant.findUniqueOrThrow({ where: { id: d.restaurantId } });
      if (/^\d{13}$/.test(r.ruc ?? '')) {
        data.accessKey = claveAcceso({
          fecha: d.issuedAt,
          timeZone: r.timezone,
          codDoc: d.kind === 'FACTURA' ? '01' : '04',
          ruc: r.ruc!,
          ambiente: d.environment as Ambiente,
          estab: d.number.slice(0, 3),
          ptoEmi: d.number.slice(4, 7),
          secuencial: d.sequential,
        });
      }
    }
    await this.tp.db.electronicDoc.update({ where: { id }, data });
    this.worker.kick();
    return { ok: true };
  }

  /** XML autorizado (lo que se entrega al cliente), o el firmado si aún no se autoriza. */
  async xml(id: string): Promise<{ fileName: string; xml: string }> {
    const d = await this.tp.db.electronicDoc.findUnique({ where: { id } });
    const file = d && xmlParaCliente(d);
    if (!file) throw new NotFoundException('Este comprobante aún no se firma.');
    return file;
  }

  /** RIDE en PDF (base64, la pantalla lo guarda como archivo). */
  async pdf(id: string): Promise<{ fileName: string; base64: string }> {
    const d = await this.tp.db.electronicDoc.findUnique({ where: { id } });
    const file = d && xmlParaCliente(d);
    if (!d?.signedXml || !file) throw new NotFoundException('Este comprobante aún no se firma.');
    const r = await this.tp.db.restaurant.findUniqueOrThrow({ where: { id: d.restaurantId } });
    const pdf = await ridePdf({
      signedXml: d.signedXml,
      status: d.status,
      authorizationNumber: d.authorizationNumber,
      authorizedAt: d.authorizedAt,
      timeZone: r.timezone,
    });
    return { fileName: file.fileName.replace(/xml$/, 'pdf'), base64: pdf.toString('base64') };
  }

  /** Envía el comprobante autorizado al correo del cliente (o al indicado). */
  async sendEmail(
    id: string,
    to?: string,
  ): Promise<{ sent: true; to: string } | { sent: false; reason: string }> {
    // Primero dentro del negocio: no se puede enviar el comprobante de otro.
    const d = await this.tp.db.electronicDoc.findUnique({ where: { id }, select: { id: true } });
    if (!d) throw new NotFoundException('No se encontró el comprobante.');
    return this.worker.sendEmail(id, to);
  }

  /** Para el comprobante impreso. */
  async infoForInvoice(invoiceId: string): Promise<ElectronicInfoDto | null> {
    return electronicInfo(await this.tp.db.electronicDoc.findUnique({ where: { invoiceId } }));
  }
}

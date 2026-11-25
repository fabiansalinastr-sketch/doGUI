import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { type ElectronicDoc, type Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { decrypt, decryptText } from './cert-crypto';
import { type Ambiente } from './comprobantes';
import { DatosError, xmlDe } from './datos';
import { firmarXml, FirmaError, leerP12 } from './firma';
import { SriClient, type SriMensaje } from './sri-client';
import { correoComprobante, destinoDe, validEmail } from './factura-email';
import { Mailer } from './mailer';

const EVERY_MS = 30_000;
const BATCH = 20;
/** Claves que el SRI ya tiene: se pasa a consultar la autorización. */
const YA_RECIBIDA = new Set(['43', '45', '70']);

/**
 * Envío en segundo plano (esquema offline del SRI): firma, recepción y autorización. Reintenta
 * con espera creciente si el SRI no responde; los rechazos quedan para que el dueño los vea.
 */
@Injectable()
export class SriWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(SriWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;
  private again = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly client: SriClient,
    private readonly mailer: Mailer,
  ) {}

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => this.kick(), EVERY_MS);
    this.timer.unref();
    setTimeout(() => this.kick(), 5_000).unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Procesa lo pendiente ahora (después de cobrar). No espera ni lanza errores. */
  kick(): void {
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = this.run()
      .then(() => undefined)
      .catch((e: unknown) => this.logger.error('Envío al SRI falló', e))
      .finally(() => {
        this.running = null;
        if (this.again) {
          this.again = false;
          this.kick();
        }
      });
  }

  /** Para pruebas: procesa hasta que no quede nada listo para enviar. */
  async drain(): Promise<void> {
    if (this.running) await this.running;
    for (let i = 0; i < 10; i++) {
      const n = await this.run();
      if (n === 0) break;
    }
  }

  private async run(): Promise<number> {
    const due = await this.prisma.electronicDoc.findMany({
      where: { status: { in: ['PENDIENTE', 'RECIBIDA'] }, nextAttemptAt: { lte: new Date() } },
      orderBy: { nextAttemptAt: 'asc' },
      take: BATCH,
    });
    for (const doc of due) await this.process(doc);
    return due.length;
  }

  private async update(id: string, data: Prisma.ElectronicDocUpdateInput): Promise<void> {
    await this.prisma.electronicDoc.update({ where: { id }, data });
  }

  private retryLater(doc: ElectronicDoc, mensaje: string): Promise<void> {
    const minutes = Math.min(60, 2 ** Math.min(doc.attempts, 6));
    return this.update(doc.id, {
      attempts: { increment: 1 },
      nextAttemptAt: new Date(Date.now() + minutes * 60_000),
      messages: [{ tipo: 'ERROR', mensaje }] as Prisma.InputJsonValue,
    });
  }

  async process(doc: ElectronicDoc): Promise<void> {
    const ambiente = doc.environment as Ambiente;
    let signed = doc.signedXml;
    if (!signed) {
      try {
        signed = await this.sign(doc);
      } catch (e) {
        const known = e instanceof DatosError || e instanceof FirmaError;
        if (!known) this.logger.error(`No se pudo armar el comprobante ${doc.number}`, e);
        await this.update(doc.id, {
          status: 'ERROR',
          attempts: { increment: 1 },
          messages: [
            { tipo: 'ERROR', mensaje: known ? e.message : 'No se pudo armar el comprobante.' },
          ] as Prisma.InputJsonValue,
        });
        return;
      }
      await this.update(doc.id, { signedXml: signed });
    }

    if (doc.status === 'PENDIENTE') {
      let rec;
      try {
        rec = await this.client.recibir(ambiente, signed);
      } catch (e) {
        await this.retryLater(doc, `No se pudo conectar con el SRI: ${msg(e)}`);
        return;
      }
      if (
        rec.estado === 'DEVUELTA' &&
        !rec.mensajes.some((m) => YA_RECIBIDA.has(m.identificador))
      ) {
        await this.update(doc.id, {
          status: 'DEVUELTA',
          attempts: { increment: 1 },
          messages: rec.mensajes as unknown as Prisma.InputJsonValue,
        });
        return;
      }
      // Recibida: el SRI tarda unos segundos en autorizar.
      await this.update(doc.id, {
        status: 'RECIBIDA',
        messages: rec.mensajes as unknown as Prisma.InputJsonValue,
        nextAttemptAt: new Date(Date.now() + 3_000),
      });
      await sleep(process.env.NODE_ENV === 'test' ? 0 : 3_000);
    }

    let aut;
    try {
      aut = await this.client.autorizar(ambiente, doc.accessKey);
    } catch (e) {
      await this.retryLater(doc, `No se pudo consultar la autorización: ${msg(e)}`);
      return;
    }
    if (aut.estado === 'AUTORIZADO') {
      await this.update(doc.id, {
        status: 'AUTORIZADO',
        authorizationNumber: aut.numeroAutorizacion ?? doc.accessKey,
        authorizedAt: aut.fechaAutorizacion ? new Date(aut.fechaAutorizacion) : new Date(),
        messages: aut.mensajes as unknown as Prisma.InputJsonValue,
        attempts: { increment: 1 },
      });
      // Al cliente que dejó su correo le llega su comprobante (si el envío está configurado).
      if (this.mailer.configured()) {
        await this.sendEmail(doc.id).catch((e: unknown) =>
          this.logger.error(`Correo del comprobante ${doc.number} falló`, e),
        );
      }
    } else if (aut.estado === 'NO AUTORIZADO') {
      await this.update(doc.id, {
        status: 'NO_AUTORIZADO',
        messages: aut.mensajes as unknown as Prisma.InputJsonValue,
        attempts: { increment: 1 },
      });
    } else {
      const fresh = await this.prisma.electronicDoc.findUniqueOrThrow({ where: { id: doc.id } });
      await this.retryLater(fresh, 'El SRI aún está procesando el comprobante.');
      await this.update(doc.id, { status: 'RECIBIDA' });
    }
  }

  /**
   * Envía el comprobante autorizado por correo. Sin destino, al correo que dejó el cliente.
   * Devuelve a quién se envió, o por qué no.
   */
  async sendEmail(
    id: string,
    to?: string,
  ): Promise<{ sent: true; to: string } | { sent: false; reason: string }> {
    const doc = await this.prisma.electronicDoc.findUniqueOrThrow({ where: { id } });
    if (doc.status !== 'AUTORIZADO') return { sent: false, reason: 'Aún no está autorizado.' };
    if (!this.mailer.configured()) {
      return { sent: false, reason: 'El envío de correos no está configurado.' };
    }
    const dest = to?.trim() || (await this.prisma.$transaction((tx) => destinoDe(tx, doc))).email;
    if (!validEmail(dest)) return { sent: false, reason: 'El cliente no dejó un correo válido.' };
    const mail = await this.prisma.$transaction((tx) => correoComprobante(tx, doc, dest));
    try {
      await this.mailer.send(mail);
    } catch (e) {
      await this.update(id, { emailTo: dest, emailError: msg_(e) });
      return { sent: false, reason: 'No se pudo enviar el correo. Intenta más tarde.' };
    }
    await this.update(id, { emailTo: dest, emailedAt: new Date(), emailError: null });
    return { sent: true, to: dest };
  }

  private async sign(doc: ElectronicDoc): Promise<string> {
    const s = await this.prisma.sriSettings.findUnique({
      where: { restaurantId: doc.restaurantId },
    });
    if (!s?.certP12 || !s.certPassword)
      throw new FirmaError('El negocio no tiene firma electrónica.');
    const firma = leerP12(decrypt(Buffer.from(s.certP12)), decryptText(s.certPassword));
    const xml = await this.prisma.$transaction((tx) => xmlDe(tx, doc));
    return firmarXml(xml, firma);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const msg_ = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);

export type { SriMensaje };

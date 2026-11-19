import { Injectable, NotFoundException } from '@nestjs/common';
import {
  type CustomerExportDto,
  type CustomerPrivacyItemDto,
  DomainEventType,
} from '@dogui/shared';
import { DomainEventsService } from '../events/domain-events.service';
import { TenantPrismaService } from '../tenancy/tenant-prisma.service';

export interface AnonymizeCustomerResult {
  customerId: string;
  /** Comprobantes a los que se les quitó correo, teléfono y «a nombre de». */
  invoicesCleaned: number;
}

/**
 * Derecho de supresión (LOPDP): el dueño del restaurante puede pedir que se borren los datos
 * personales de un cliente.
 *
 * No se puede borrar todo: los comprobantes emitidos son documentos tributarios que el
 * restaurante debe conservar. Por eso:
 *  - Se borran del cliente: cédula/RUC, nombre, teléfono y correo (ya no se puede buscar ni
 *    contactar, y la ficha queda como un registro vacío para no romper las ventas históricas).
 *  - De los comprobantes se quitan correo, teléfono y «a nombre de» (no son obligatorios).
 *  - De sus transferencias se quitan el titular y la foto del comprobante.
 *  - Se conservan en el comprobante el nombre y el documento de identidad del comprador, por la
 *    obligación legal de conservar el registro tributario.
 * Queda un evento de auditoría sin datos personales.
 */
@Injectable()
export class CustomerPrivacyService {
  constructor(
    private readonly tp: TenantPrismaService,
    private readonly events: DomainEventsService,
  ) {}

  /** Busca clientes por nombre, documento, teléfono o correo (los 30 más recientes si no hay texto). */
  async search(q: string | undefined): Promise<CustomerPrivacyItemDto[]> {
    const term = q?.trim();
    const rows = await this.tp.db.customer.findMany({
      where: term
        ? {
            OR: [
              { name: { contains: term, mode: 'insensitive' } },
              { email: { contains: term, mode: 'insensitive' } },
              { idNumber: { contains: term } },
              { phone: { contains: term } },
            ],
          }
        : {},
      orderBy: { updatedAt: 'desc' },
      take: 30,
      include: { _count: { select: { invoices: true } } },
    });
    return rows.map((c) => ({
      id: c.id,
      idType: c.idType,
      idNumber: c.idNumber,
      name: c.name,
      phone: c.phone,
      email: c.email,
      createdAt: c.createdAt.toISOString(),
      invoicesCount: c._count.invoices,
      anonymized: !c.idNumber && !c.name && !c.phone && !c.email,
    }));
  }

  /** Derecho de acceso y portabilidad: todo lo que doGui guarda de este cliente. */
  async export(customerId: string): Promise<CustomerExportDto> {
    const c = await this.tp.db.customer.findFirst({ where: { id: customerId } });
    if (!c) throw new NotFoundException('No encontramos a ese cliente.');
    const invoices = await this.tp.db.invoice.findMany({
      where: { customerId: c.id },
      orderBy: { issuedAt: 'asc' },
      include: {
        bill: {
          select: {
            totalCents: true,
            payments: {
              where: { method: 'TRANSFERENCIA' },
              select: { payerName: true, amountCents: true, proofMediaId: true },
            },
          },
        },
      },
    });
    return {
      exportedAt: new Date().toISOString(),
      customer: {
        id: c.id,
        idType: c.idType,
        idNumber: c.idNumber,
        name: c.name,
        phone: c.phone,
        email: c.email,
        createdAt: c.createdAt.toISOString(),
      },
      invoices: invoices.map((i) => ({
        number: i.number,
        issuedAt: i.issuedAt.toISOString(),
        customerName: i.customerName,
        customerIdNumber: i.customerIdNumber,
        customerEmail: i.customerEmail,
        customerPhone: i.customerPhone,
        aNombreDe: i.aNombreDe,
        totalCents: i.bill.totalCents,
        transfers: i.bill.payments.map((p) => ({
          payerName: p.payerName,
          amountCents: p.amountCents,
          hasProofPhoto: !!p.proofMediaId,
        })),
      })),
    };
  }

  async anonymize(customerId: string): Promise<AnonymizeCustomerResult> {
    const customer = await this.tp.db.customer.findFirst({
      where: { id: customerId },
      select: { id: true },
    });
    if (!customer) throw new NotFoundException('No encontramos a ese cliente.');

    let invoicesCleaned = 0;
    await this.tp.db.$transaction(async (tx) => {
      await tx.customer.update({
        where: { id: customer.id },
        data: { idNumber: null, phone: null, name: null, email: null },
      });
      const r = await tx.invoice.updateMany({
        where: { customerId: customer.id },
        data: { customerEmail: null, customerPhone: null, aNombreDe: null },
      });
      invoicesCleaned = r.count;
      // Transferencias de sus cuentas: el titular y la foto del comprobante (nombre, número de
      // cuenta) también son datos personales y no hacen falta para el registro tributario.
      const payments = await tx.payment.findMany({
        where: { bill: { customerId: customer.id }, method: 'TRANSFERENCIA' },
        select: { id: true, proofMediaId: true },
      });
      const proofIds = payments.map((p) => p.proofMediaId).filter((x): x is string => !!x);
      if (payments.length) {
        await tx.payment.updateMany({
          where: { id: { in: payments.map((p) => p.id) } },
          data: { payerName: null, proofMediaId: null },
        });
      }
      if (proofIds.length) {
        await tx.mediaFile.deleteMany({ where: { id: { in: proofIds }, kind: 'COMPROBANTE' } });
      }
      await this.events.record(
        DomainEventType.CLIENTE_ANONIMIZADO,
        { customerId: customer.id, invoicesCleaned },
        tx,
      );
    });
    return { customerId: customer.id, invoicesCleaned };
  }
}

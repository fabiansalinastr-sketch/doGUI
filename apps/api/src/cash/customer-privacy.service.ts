import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type CustomerExportDto,
  type AnonymizeOnlineResult,
  type CustomerPrivacyItemDto,
  DomainEventType,
  type OnlineOrderExportDto,
  type OnlineOrderPersonDto,
} from '@dogui/shared';
import { DomainEventsService } from '../events/domain-events.service';
import { type TenantClient, TenantPrismaService } from '../tenancy/tenant-prisma.service';

/** Celular que queda en los pedidos online ya anonimizados. */
export const ANON_PHONE = 'eliminado';
export const ANON_NAME = 'Cliente anonimizado';
const OPEN_WEB = ['NUEVO', 'ACEPTADO', 'ENVIADO'];
const OPEN_STORE = ['NUEVO', 'CONFIRMADO', 'LISTO', 'ENVIADO'];

const cleanPhone = (v: string) => v.replace(/[\s-]/g, '');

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

  /** Personas con pedidos online (restaurante y tienda), agrupadas por celular. */
  async searchOnline(q: string | undefined): Promise<OnlineOrderPersonDto[]> {
    const term = q?.trim();
    const digits = term ? cleanPhone(term) : '';
    const or: object[] = [];
    if (term) or.push({ customerName: { contains: term, mode: 'insensitive' } });
    if (digits.length >= 4 && /^[\d+]+$/.test(digits)) or.push({ phone: { contains: digits } });
    const where = term ? { OR: or } : {};
    const select = { phone: true, customerName: true, status: true } as const;
    const [web, store] = await Promise.all([
      this.tp.db.webOrder.findMany({ where, orderBy: { createdAt: 'desc' }, take: 200, select }),
      this.tp.db.storeOrder.findMany({ where, orderBy: { createdAt: 'desc' }, take: 200, select }),
    ]);
    const people = new Map<string, OnlineOrderPersonDto>();
    const add = (o: { phone: string; customerName: string; status: string }, open: string[]) => {
      if (o.phone === ANON_PHONE) return;
      const p = people.get(o.phone) ?? {
        phone: o.phone,
        name: o.customerName,
        ordersCount: 0,
        openCount: 0,
      };
      p.ordersCount += 1;
      if (open.includes(o.status)) p.openCount += 1;
      people.set(o.phone, p);
    };
    web.forEach((o) => add(o, OPEN_WEB));
    store.forEach((o) => add(o, OPEN_STORE));
    return [...people.values()].slice(0, 30);
  }

  /** Derecho de acceso: todos los pedidos online de un celular. */
  async exportOnline(phoneRaw: string): Promise<OnlineOrderExportDto> {
    const phone = this.validPhone(phoneRaw);
    const [web, store] = await Promise.all([
      this.tp.db.webOrder.findMany({ where: { phone }, orderBy: { createdAt: 'asc' } }),
      this.tp.db.storeOrder.findMany({ where: { phone }, orderBy: { createdAt: 'asc' } }),
    ]);
    if (web.length + store.length === 0) {
      throw new NotFoundException('No encontramos pedidos con ese celular.');
    }
    return {
      exportedAt: new Date().toISOString(),
      phone,
      orders: [
        ...web.map((o) => ({
          kind: 'RESTAURANTE' as const,
          number: o.number,
          createdAt: o.createdAt.toISOString(),
          status: o.status,
          delivery: o.delivery,
          payment: o.payment,
          customerName: o.customerName,
          email: null,
          address: o.address,
          reference: o.reference,
          zoneName: o.zoneName,
          notes: o.notes,
          totalCents: o.totalCents,
        })),
        ...store.map((o) => ({
          kind: 'TIENDA' as const,
          number: o.number,
          createdAt: o.createdAt.toISOString(),
          status: o.status,
          delivery: o.delivery,
          payment: o.payment,
          customerName: o.customerName,
          email: o.email,
          address: o.address,
          reference: o.reference,
          zoneName: o.zoneName,
          notes: o.notes,
          totalCents: o.totalCents,
        })),
      ],
    };
  }

  /**
   * Borra el nombre, celular, correo, dirección, referencia y notas de los pedidos online de
   * un celular (y la ficha de cliente con ese celular, si existe). Se conservan fechas, montos
   * y productos, que son registro contable. No se permite con pedidos todavía en curso.
   */
  async anonymizeOnline(phoneRaw: string): Promise<AnonymizeOnlineResult> {
    const phone = this.validPhone(phoneRaw);
    const [openWeb, openStore] = await Promise.all([
      this.tp.db.webOrder.count({ where: { phone, status: { in: OPEN_WEB } } }),
      this.tp.db.storeOrder.count({ where: { phone, status: { in: OPEN_STORE } } }),
    ]);
    if (openWeb + openStore > 0) {
      throw new ConflictException(
        'Esa persona tiene pedidos en curso. Espera a que se entreguen o cancélalos primero.',
      );
    }
    const result: AnonymizeOnlineResult = { webOrders: 0, storeOrders: 0, customers: 0 };
    await this.tp.db.$transaction(async (tx) => {
      // Fotos de comprobante que subió el cliente: se borran con el resto de sus datos.
      const proofs = await Promise.all([
        tx.webOrder.findMany({
          where: { phone, proofMediaId: { not: null } },
          select: { proofMediaId: true },
        }),
        tx.storeOrder.findMany({
          where: { phone, proofMediaId: { not: null } },
          select: { proofMediaId: true },
        }),
      ]);
      const proofIds = proofs.flat().map((p) => p.proofMediaId!);
      const webs = await tx.webOrder.findMany({
        where: { phone },
        select: { id: true, orderId: true },
      });
      if (webs.length > 0) {
        const r = await tx.webOrder.updateMany({
          where: { phone },
          data: {
            customerName: ANON_NAME,
            phone: ANON_PHONE,
            address: null,
            reference: null,
            destLat: null,
            destLng: null,
            notes: null,
            proofMediaId: null,
          },
        });
        result.webOrders = r.count;
        const orderIds = webs.map((w) => w.orderId).filter((id): id is string => !!id);
        if (orderIds.length > 0) {
          // El pedido interno lleva el nombre del cliente en «a nombre de».
          await tx.order.updateMany({
            where: { id: { in: orderIds } },
            data: { guestName: 'Pedido online' },
          });
        }
      }
      const rs = await tx.storeOrder.updateMany({
        where: { phone },
        data: {
          customerName: ANON_NAME,
          phone: ANON_PHONE,
          email: null,
          address: null,
          reference: null,
          destLat: null,
          destLng: null,
          notes: null,
          proofMediaId: null,
        },
      });
      const ra = await tx.layawayRequest.updateMany({
        where: { phone },
        data: { customerName: ANON_NAME, phone: ANON_PHONE, notes: null },
      });
      result.storeOrders = rs.count + ra.count;
      if (proofIds.length > 0) {
        await tx.mediaFile.deleteMany({ where: { id: { in: proofIds }, kind: 'COMPROBANTE' } });
      }
      const customers = await tx.customer.findMany({ where: { phone }, select: { id: true } });
      for (const c of customers) await this.clearCustomer(tx, c.id);
      result.customers = customers.length;
      await this.events.record(
        DomainEventType.CLIENTE_ANONIMIZADO,
        { source: 'PEDIDOS_ONLINE', ...result },
        tx,
      );
    });
    if (result.webOrders + result.storeOrders + result.customers === 0) {
      throw new NotFoundException('No encontramos pedidos con ese celular.');
    }
    return result;
  }

  private validPhone(raw: string): string {
    const phone = cleanPhone(raw ?? '');
    if (!/^[\d+]{7,16}$/.test(phone)) throw new BadRequestException('Escribe un celular válido.');
    return phone;
  }

  /** Borra los datos personales de la ficha del cliente y de sus comprobantes; devuelve cuántos. */
  private async clearCustomer(
    tx: Parameters<Parameters<TenantClient['$transaction']>[0]>[0],
    customerId: string,
  ): Promise<number> {
    await tx.customer.update({
      where: { id: customerId },
      data: { idNumber: null, phone: null, name: null, email: null },
    });
    const r = await tx.invoice.updateMany({
      where: { customerId },
      data: { customerEmail: null, customerPhone: null, aNombreDe: null },
    });
    return r.count;
  }

  async anonymize(customerId: string): Promise<AnonymizeCustomerResult> {
    const customer = await this.tp.db.customer.findFirst({
      where: { id: customerId },
      select: { id: true },
    });
    if (!customer) throw new NotFoundException('No encontramos a ese cliente.');

    let invoicesCleaned = 0;
    await this.tp.db.$transaction(async (tx) => {
      invoicesCleaned = await this.clearCustomer(tx, customer.id);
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

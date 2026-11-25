import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  type AuthUser,
  type CreditNoteDto,
  DomainEventType,
  type InvoiceListItemDto,
  type PayMethod,
  SocketEvents,
} from '@dogui/shared';
import { type Prisma } from '@prisma/client';
import { DomainEventsService } from '../events/domain-events.service';
import { RealtimeService } from '../realtime/realtime.service';
import { registrarComprobante } from '../sri/emision';
import { SriWorker } from '../sri/sri.worker';
import { requireRestaurantId } from '../tenancy/tenant-context';
import { TenantPrismaService } from '../tenancy/tenant-prisma.service';
import { CashSessionsService } from './cash-sessions.service';

const NOTE_INCLUDE = {
  invoice: { select: { number: true } },
  createdBy: { select: { name: true } },
} satisfies Prisma.CreditNoteInclude;

type NoteWith = Prisma.CreditNoteGetPayload<{ include: typeof NOTE_INCLUDE }>;

export function toCreditNoteDto(n: NoteWith): CreditNoteDto {
  return {
    id: n.id,
    number: n.number,
    invoiceId: n.invoiceId,
    invoiceNumber: n.invoice.number,
    reason: n.reason,
    refundMethod: n.refundMethod,
    amountCents: n.amountCents,
    createdAt: n.createdAt.toISOString(),
    createdByName: n.createdBy.name,
  };
}

/**
 * Comprobantes emitidos y notas de crédito. Una nota de crédito anula el comprobante completo:
 * la cuenta pasa a ANULADA (sale de las ventas y reportes) y el dinero se devuelve desde la caja
 * abierta. Con la facturación electrónica del SRI, este mismo paso emitirá la nota de crédito
 * electrónica que referencia la factura.
 */
@Injectable()
export class CreditNotesService {
  constructor(
    private readonly tp: TenantPrismaService,
    private readonly cash: CashSessionsService,
    private readonly realtime: RealtimeService,
    private readonly events: DomainEventsService,
    private readonly sri: SriWorker,
  ) {}

  /** Últimos comprobantes; `q` busca por número (o parte final) o por cliente. */
  async list(q: string | undefined, limit = 50): Promise<InvoiceListItemDto[]> {
    const term = q?.trim();
    const rows = await this.tp.db.invoice.findMany({
      where: term
        ? {
            OR: [
              { number: { contains: term } },
              { customerName: { contains: term, mode: 'insensitive' } },
              { customerIdNumber: { startsWith: term } },
            ],
          }
        : undefined,
      orderBy: { issuedAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 200),
      include: {
        bill: { select: { totalCents: true, order: { select: { number: true, table: true } } } },
        creditNote: { select: { number: true } },
      },
    });
    return rows.map((i) => ({
      id: i.id,
      number: i.number,
      issuedAt: i.issuedAt.toISOString(),
      tableName: i.bill.order.table.name,
      orderNumber: i.bill.order.number,
      customerName: i.aNombreDe ? `${i.aNombreDe} (consumidor final)` : i.customerName,
      totalCents: i.bill.totalCents,
      creditNoteNumber: i.creditNote?.number ?? null,
    }));
  }

  async forInvoice(invoiceId: string): Promise<CreditNoteDto | null> {
    const n = await this.tp.db.creditNote.findUnique({
      where: { invoiceId },
      include: NOTE_INCLUDE,
    });
    return n ? toCreditNoteDto(n) : null;
  }

  async create(
    invoiceId: string,
    reason: string,
    refundMethod: PayMethod,
    actor: AuthUser,
  ): Promise<CreditNoteDto> {
    // La devolución sale de la caja abierta (en efectivo, del cajón).
    const session = await this.cash.requireOpen();
    const inv = await this.tp.db.invoice.findUnique({
      where: { id: invoiceId },
      include: { bill: true, creditNote: { select: { id: true } } },
    });
    if (!inv) throw new NotFoundException('No se encontró el comprobante.');
    if (inv.creditNote || inv.bill.status === 'ANULADA') {
      throw new ConflictException('Este comprobante ya está anulado.');
    }
    if (inv.bill.status !== 'PAGADA') {
      throw new ConflictException('Solo se anulan comprobantes de cuentas cobradas.');
    }

    let noteId = '';
    await this.tp.db.$transaction(async (tx) => {
      const { count } = await tx.bill.updateMany({
        where: { id: inv.billId, status: 'PAGADA' },
        data: { status: 'ANULADA' },
      });
      if (count !== 1) throw new ConflictException('Este comprobante ya está anulado.');
      // Secuencia propia de notas de crédito, incrementada en la misma transacción (sin huecos).
      const r = await tx.restaurant.update({
        where: { id: requireRestaurantId() },
        data: { creditNoteSeq: { increment: 1 } },
      });
      const number = `${r.invoiceEstablishment}-${r.invoiceEmissionPoint}-${String(r.creditNoteSeq).padStart(9, '0')}`;
      const note = await tx.creditNote.create({
        data: {
          restaurantId: requireRestaurantId(),
          invoiceId,
          cashSessionId: session.id,
          number,
          sequential: r.creditNoteSeq,
          reason,
          refundMethod,
          amountCents: inv.bill.totalCents,
          createdById: actor.id,
        },
      });
      noteId = note.id;
      // Si la factura fue electrónica, la anulación también va al SRI (nota de crédito 04).
      if (await tx.electronicDoc.findUnique({ where: { invoiceId }, select: { id: true } })) {
        await registrarComprobante(tx, r, {
          kind: 'NOTA_CREDITO',
          number,
          sequential: r.creditNoteSeq,
          issuedAt: note.createdAt,
          creditNoteId: note.id,
        });
      }
      await this.events.record(
        DomainEventType.COMPROBANTE_ANULADO,
        {
          invoiceId,
          invoiceNumber: inv.number,
          creditNoteNumber: number,
          billId: inv.billId,
          orderId: inv.bill.orderId,
          amountCents: inv.bill.totalCents,
          refundMethod,
          reason,
        },
        tx,
      );
    });
    this.realtime.toCashiers(SocketEvents.CASH_UPDATED);
    this.sri.kick();
    const n = await this.tp.db.creditNote.findUniqueOrThrow({
      where: { id: noteId },
      include: NOTE_INCLUDE,
    });
    return toCreditNoteDto(n);
  }
}

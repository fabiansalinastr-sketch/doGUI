import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type AuthUser,
  type BillDto,
  type BillingOverviewDto,
  type BillSettings,
  type BillTotals,
  BillingError,
  calculateBill,
  effectiveServiceRateBp,
  combinedStatus,
  CONSUMIDOR_FINAL_ID,
  type CreateBillsRequest,
  type CustomerDto,
  type CustomerInput,
  type DiscountInput,
  type DiscountRequest,
  DomainEventType,
  formatCents,
  type InvoiceDto,
  type OrderUpdatedPayload,
  type PayBillRequest,
  type PayBillResponse,
  SocketEvents,
  splitEqual,
  validarCedula,
  validarRuc,
  validarTelefonoEc,
  type RateTotals,
  TAX_REGIME_LEGENDS,
  type TaxRegime,
} from '@dogui/shared';
import { type Bill, type Customer, type Prisma, type Restaurant } from '@prisma/client';
import { isUniqueViolation } from '../common/prisma-errors';
import { toCreditNoteDto } from './credit-notes.service';
import { DomainEventsService } from '../events/domain-events.service';
import { RealtimeService } from '../realtime/realtime.service';
import { requireRestaurantId } from '../tenancy/tenant-context';
import { type TenantClient, TenantPrismaService } from '../tenancy/tenant-prisma.service';
import { CashSessionsService } from './cash-sessions.service';
import { FacturacionService } from './facturacion.service';
import { SriWorker } from '../sri/sri.worker';
import { electronicInfo } from '../sri/sri.service';

type Tx = Parameters<Parameters<TenantClient['$transaction']>[0]>[0];

const BILL_INCLUDE = {
  items: {
    where: { status: { not: 'CANCELADO' }, parentItemId: null },
    orderBy: { createdAt: 'asc' },
  },
  payments: { orderBy: { createdAt: 'asc' } },
  invoice: { select: { id: true, number: true } },
  discountBy: { select: { name: true } },
} satisfies Prisma.BillInclude;

type BillWith = Prisma.BillGetPayload<{ include: typeof BILL_INCLUDE }>;

const MAX_PARTS = 20;

/** Configuración para cobrar un pedido (para llevar puede ir sin servicio). */
function settingsOf(r: Restaurant, takeaway: boolean): BillSettings {
  const serviceRateBp = effectiveServiceRateBp(r, takeaway);
  return {
    ivaRateBp: r.ivaRateBp,
    pricesIncludeIva: r.pricesIncludeIva,
    serviceEnabled: serviceRateBp > 0,
    serviceRateBp,
  };
}

/** La configuración con la que se generó la cuenta (queda congelada en la cuenta). */
function settingsOfBill(b: Bill): BillSettings {
  return {
    ivaRateBp: b.ivaRateBp,
    pricesIncludeIva: b.pricesIncludeIva,
    serviceEnabled: b.serviceRateBp > 0,
    serviceRateBp: b.serviceRateBp,
  };
}

/** Desglose por tarifa guardado en la cuenta (las antiguas: una sola tarifa, la general). */
function byRateOf(b: Bill): RateTotals[] {
  if (Array.isArray(b.taxBreakdown)) return b.taxBreakdown as unknown as RateTotals[];
  return [
    {
      ivaRateBp: b.ivaRateBp,
      grossCents: b.grossCents,
      baseCents: b.baseCents,
      ivaCents: b.ivaCents,
    },
  ];
}

function totalsOf(b: Bill): BillTotals {
  return {
    byRate: byRateOf(b),
    grossCents: b.grossCents,
    discountCents: b.discountCents,
    netCents: b.grossCents - b.discountCents,
    baseCents: b.baseCents,
    ivaCents: b.ivaCents,
    serviceCents: b.serviceCents,
    totalCents: b.totalCents,
  };
}

@Injectable()
export class BillingService {
  constructor(
    private readonly tp: TenantPrismaService,
    private readonly cash: CashSessionsService,
    private readonly facturacion: FacturacionService,
    private readonly realtime: RealtimeService,
    private readonly events: DomainEventsService,
    private readonly sri: SriWorker,
  ) {}

  // ─────────────────────────── Vista de la cuenta ───────────────────────────

  async overview(orderId: string): Promise<BillingOverviewDto> {
    const order = await this.tp.db.order.findUnique({
      where: { id: orderId },
      include: {
        table: true,
        waiter: { select: { name: true } },
        items: {
          where: { status: { not: 'CANCELADO' }, parentItemId: null },
          orderBy: { createdAt: 'asc' },
          include: { parts: { select: { status: true } } },
        },
        bills: { include: BILL_INCLUDE, orderBy: { partNumber: 'asc' } },
      },
    });
    if (!order) throw new NotFoundException('No se encontró el pedido.');
    const r = await this.restaurant();
    // En partes iguales, los ítems quedan en la parte 1; se muestran en todas.
    const all = order.items.map((i) => ({
      id: i.id,
      dishName: i.dishName,
      options: i.optionsLabel,
      quantity: i.quantity,
      unitPriceCents: i.unitPriceCents,
      // Plato en varias estaciones: entregado cuando todas sus partes lo están.
      status: combinedStatus([i.status, ...i.parts.map((p) => p.status)]),
    }));
    return {
      orderId: order.id,
      orderNumber: order.number,
      orderStatus: order.status,
      tableId: order.tableId,
      tableName: order.table.name,
      guestName: order.guestName,
      waiterName: order.waiter.name,
      items: all.map((i) => ({ ...i, notDelivered: i.status !== 'ENTREGADO' })),
      totals: calculateBill(order.items, settingsOf(r, order.table.kind === 'LLEVAR')),
      serviceRateBp: settingsOf(r, order.table.kind === 'LLEVAR').serviceRateBp,
      bills: order.bills.map((b) => this.toBillDto(b, all)),
      consumidorFinalLimitCents: r.consumidorFinalLimitCents,
    };
  }

  // ─────────────────────────── Generar / dividir ───────────────────────────

  /**
   * Genera la(s) cuenta(s) de un pedido: una sola, partes iguales o por ítems. Si ya había una
   * división sin cobrar, se reemplaza; si alguna parte ya se cobró, no se puede rehacer.
   */
  async createBills(orderId: string, dto: CreateBillsRequest): Promise<BillingOverviewDto> {
    const session = await this.cash.requireOpen();
    const order = await this.tp.db.order.findUnique({
      where: { id: orderId },
      include: {
        items: { where: { status: { not: 'CANCELADO' }, parentItemId: null } },
        bills: true,
        table: { select: { kind: true } },
      },
    });
    if (!order) throw new NotFoundException('No se encontró el pedido.');
    if (order.status === 'CERRADO') throw new ConflictException('El pedido ya está cerrado.');
    if (order.bills.some((b) => b.status === 'PAGADA')) {
      throw new ConflictException(
        'Ya se cobró una parte de esta cuenta: cobra las partes pendientes.',
      );
    }
    if (order.items.length === 0)
      throw new ConflictException('El pedido no tiene platos para cobrar.');

    const r = await this.restaurant();
    const settings = settingsOf(r, order.table.kind === 'LLEVAR');
    const snapshot = {
      ivaRateBp: r.ivaRateBp,
      pricesIncludeIva: r.pricesIncludeIva,
      serviceRateBp: settings.serviceRateBp,
    };

    // Partes a crear: totales + ítems de cada una.
    let parts: { totals: BillTotals; itemIds: string[] }[];
    try {
      if (dto.mode === 'NINGUNA') {
        parts = [
          { totals: calculateBill(order.items, settings), itemIds: order.items.map((i) => i.id) },
        ];
      } else if (dto.mode === 'IGUALES') {
        const n = dto.parts ?? 0;
        if (!Number.isInteger(n) || n < 2 || n > MAX_PARTS) {
          throw new BadRequestException(`Elige entre 2 y ${MAX_PARTS} partes.`);
        }
        const whole = calculateBill(order.items, settings);
        parts = splitEqual(whole, n, settings.pricesIncludeIva).map((totals, i) => ({
          totals,
          itemIds: i === 0 ? order.items.map((x) => x.id) : [],
        }));
      } else {
        const groups = (dto.groups ?? []).filter((g) => g.length > 0);
        if (groups.length < 2 || groups.length > MAX_PARTS) {
          throw new BadRequestException(`Reparte los platos en entre 2 y ${MAX_PARTS} partes.`);
        }
        const ids = groups.flat();
        const billable = new Set(order.items.map((i) => i.id));
        if (new Set(ids).size !== ids.length)
          throw new BadRequestException('Un plato quedó en dos partes.');
        if (ids.length !== billable.size || ids.some((id) => !billable.has(id))) {
          throw new BadRequestException('Cada plato debe quedar en exactamente una parte.');
        }
        const byId = new Map(order.items.map((i) => [i.id, i]));
        parts = groups.map((g) => ({
          totals: calculateBill(
            g.map((id) => byId.get(id)!),
            settings,
          ),
          itemIds: g,
        }));
      }
    } catch (e) {
      if (e instanceof BillingError) throw new BadRequestException(e.message);
      throw e;
    }

    await this.tp.db.$transaction(async (tx) => {
      // Rehace una división previa sin cobrar.
      await tx.orderItem.updateMany({ where: { orderId }, data: { billId: null } });
      await tx.bill.deleteMany({ where: { orderId, status: 'ABIERTA' } });
      for (const [i, p] of parts.entries()) {
        const bill = await tx.bill.create({
          data: {
            restaurantId: requireRestaurantId(),
            orderId,
            cashSessionId: session.id,
            splitMode: dto.mode,
            partNumber: i + 1,
            partsCount: parts.length,
            ...snapshot,
            grossCents: p.totals.grossCents,
            discountCents: p.totals.discountCents,
            baseCents: p.totals.baseCents,
            ivaCents: p.totals.ivaCents,
            serviceCents: p.totals.serviceCents,
            totalCents: p.totals.totalCents,
            taxBreakdown: p.totals.byRate as unknown as Prisma.InputJsonValue,
          },
        });
        if (p.itemIds.length > 0) {
          await tx.orderItem.updateMany({
            where: { id: { in: p.itemIds } },
            data: { billId: bill.id },
          });
        }
      }
      if (order.status === 'ABIERTO') {
        await tx.order.update({
          where: { id: orderId },
          data: { status: 'POR_COBRAR', billRequestedAt: order.billRequestedAt ?? new Date() },
        });
      }
    });
    this.notifyOrder(orderId, order.tableId);
    return this.overview(orderId);
  }

  /** Deshace una división sin cobrar (vuelve a la cuenta sin generar). */
  async resetBills(orderId: string): Promise<BillingOverviewDto> {
    const order = await this.tp.db.order.findUnique({
      where: { id: orderId },
      include: { bills: true },
    });
    if (!order) throw new NotFoundException('No se encontró el pedido.');
    if (order.bills.some((b) => b.status === 'PAGADA')) {
      throw new ConflictException('Ya se cobró una parte: no se puede deshacer la división.');
    }
    await this.tp.db.$transaction(async (tx) => {
      await tx.orderItem.updateMany({ where: { orderId }, data: { billId: null } });
      await tx.bill.deleteMany({ where: { orderId, status: 'ABIERTA' } });
    });
    return this.overview(orderId);
  }

  // ─────────────────────────── Descuento ───────────────────────────

  async discount(billId: string, dto: DiscountRequest, actor: AuthUser): Promise<BillDto> {
    const bill = await this.tp.db.bill.findUnique({ where: { id: billId } });
    if (!bill) throw new NotFoundException('No se encontró la cuenta.');
    if (bill.status !== 'ABIERTA') throw new ConflictException('La cuenta ya está cobrada.');

    let discount: DiscountInput | null = null;
    if (dto.type) {
      if (!dto.reason || dto.reason.trim().length < 3) {
        throw new BadRequestException('Indica el motivo del descuento.');
      }
      discount = { type: dto.type, value: dto.value ?? 0 };
    }
    let t: BillTotals;
    try {
      // Se recalcula desde el bruto de esta parte con la configuración congelada en la cuenta.
      t = calculateBill(
        byRateOf(bill).map((r) => ({
          unitPriceCents: r.grossCents,
          quantity: 1,
          ivaRateBp: r.ivaRateBp,
        })),
        settingsOfBill(bill),
        discount,
      );
    } catch (e) {
      if (e instanceof BillingError) throw new BadRequestException(e.message);
      throw e;
    }
    await this.tp.db.$transaction(async (tx) => {
      const { count } = await tx.bill.updateMany({
        where: { id: billId, status: 'ABIERTA' },
        data: {
          discountType: discount?.type ?? null,
          discountValue: discount?.value ?? null,
          discountReason: discount ? dto.reason!.trim() : null,
          discountById: discount ? actor.id : null,
          discountCents: t.discountCents,
          baseCents: t.baseCents,
          ivaCents: t.ivaCents,
          serviceCents: t.serviceCents,
          totalCents: t.totalCents,
          taxBreakdown: t.byRate as unknown as Prisma.InputJsonValue,
        },
      });
      if (count !== 1) throw new ConflictException('La cuenta ya está cobrada.');
      if (discount) {
        await this.events.record(
          DomainEventType.DESCUENTO_APLICADO,
          {
            billId,
            orderId: bill.orderId,
            type: discount.type,
            value: discount.value,
            discountCents: t.discountCents,
            reason: dto.reason!.trim(),
          },
          tx,
        );
      }
    });
    return this.billDto(billId);
  }

  // ─────────────────────────── Cobro ───────────────────────────

  async pay(billId: string, dto: PayBillRequest, actor: AuthUser): Promise<PayBillResponse> {
    const session = await this.cash.requireOpen();
    const bill = await this.tp.db.bill.findUnique({
      where: { id: billId },
      include: { order: { include: { table: true } } },
    });
    if (!bill) throw new NotFoundException('No se encontró la cuenta.');
    if (bill.status !== 'ABIERTA') throw new ConflictException('Esta cuenta ya está cobrada.');

    const changeCents = await this.checkPayments(dto.payments, bill.totalCents);

    const r = await this.restaurant();
    const customer = await this.resolveCustomer(
      dto.customer,
      bill.totalCents,
      r.consumidorFinalLimitCents,
    );

    let invoice: { invoiceId: string; number: string };
    let orderClosed = false;
    await this.tp.db.$transaction(async (tx) => {
      const now = new Date();
      const { count } = await tx.bill.updateMany({
        where: { id: billId, status: 'ABIERTA' },
        data: {
          status: 'PAGADA',
          paidAt: now,
          paidById: actor.id,
          cashSessionId: session.id,
          customerId: customer.record?.id ?? null,
        },
      });
      if (count !== 1) throw new ConflictException('Esta cuenta ya está cobrada.');

      for (const p of dto.payments) {
        const received = p.method === 'EFECTIVO' ? (p.receivedCents ?? p.amountCents) : null;
        const pay = await tx.payment.create({
          data: {
            restaurantId: requireRestaurantId(),
            billId,
            cashSessionId: session.id,
            method: p.method,
            amountCents: p.amountCents,
            receivedCents: received,
            changeCents: received === null ? null : received - p.amountCents,
            reference: p.reference?.trim() || null,
            payerName: p.method === 'TRANSFERENCIA' ? p.payerName?.trim() || null : null,
            proofMediaId: p.method === 'TRANSFERENCIA' ? (p.proofMediaId ?? null) : null,
            createdById: actor.id,
          },
        });
        await this.events.record(
          DomainEventType.PAGO_REGISTRADO,
          {
            billId,
            orderId: bill.orderId,
            paymentId: pay.id,
            method: p.method,
            amountCents: p.amountCents,
          },
          tx,
        );
      }

      invoice = await this.facturacion.emitir(
        {
          restaurantId: requireRestaurantId(),
          billId,
          customerId: customer.record?.id ?? null,
          ...customer.invoice,
          aNombreDe:
            dto.customer.idType === 'CONSUMIDOR_FINAL' ? dto.customer.name?.trim() || null : null,
        },
        tx,
      );
      await this.events.record(
        DomainEventType.COMPROBANTE_EMITIDO,
        {
          billId,
          orderId: bill.orderId,
          number: invoice.number,
          totalCents: bill.totalCents,
          customerId: customer.record?.id ?? null,
        },
        tx,
      );

      // ¿Se cobró todo? Todas las partes pagadas y ningún plato fuera de las cuentas.
      const [pendingBills, unbilled] = await Promise.all([
        tx.bill.count({ where: { orderId: bill.orderId, status: 'ABIERTA' } }),
        tx.orderItem.count({
          where: {
            orderId: bill.orderId,
            status: { not: 'CANCELADO' },
            billId: null,
            parentItemId: null,
          },
        }),
      ]);
      if (pendingBills === 0 && unbilled === 0) {
        await tx.order.update({
          where: { id: bill.orderId },
          data: { status: 'CERRADO', closedAt: now },
        });
        orderClosed = true;
      }
    });

    this.notifyOrder(bill.orderId, bill.order.tableId);
    this.sri.kick();
    this.realtime.toCashiers(SocketEvents.BILL_PAID, {
      billId,
      orderId: bill.orderId,
      totalCents: bill.totalCents,
    });
    return {
      bill: await this.billDto(billId),
      invoiceId: invoice!.invoiceId,
      invoiceNumber: invoice!.number,
      changeCents,
      orderClosed,
    };
  }

  /**
   * Valida los pagos de un cobro (cuenta o venta de tienda) y devuelve el vuelto: deben sumar
   * exactamente el total (pago mixto permitido), el efectivo recibido cubre su parte y la foto de
   * una transferencia es un comprobante de este negocio.
   */
  async checkPayments(payments: PayBillRequest['payments'], totalCents: number): Promise<number> {
    const paid = payments.reduce((s, p) => s + p.amountCents, 0);
    if (paid !== totalCents) {
      throw new BadRequestException(
        `Los pagos suman ${formatCents(paid)} y la cuenta es de ${formatCents(totalCents)}.`,
      );
    }
    let changeCents = 0;
    const dto = { payments };
    for (const p of dto.payments) {
      if (p.method === 'EFECTIVO') {
        const received = p.receivedCents ?? p.amountCents;
        if (received < p.amountCents) {
          throw new BadRequestException(
            'El efectivo recibido es menor que el monto a cobrar en efectivo.',
          );
        }
        changeCents += received - p.amountCents;
      } else if (p.receivedCents !== undefined && p.receivedCents !== null) {
        throw new BadRequestException('Solo el efectivo lleva monto recibido.');
      }
      if (p.method !== 'TRANSFERENCIA' && (p.payerName || p.proofMediaId)) {
        throw new BadRequestException(
          'El titular y la foto del comprobante son de transferencias.',
        );
      }
    }
    // Las fotos de comprobante deben ser de este restaurante y subidas como comprobante.
    const proofIds = dto.payments.map((p) => p.proofMediaId).filter((x): x is string => !!x);
    if (proofIds.length) {
      const found = await this.tp.db.mediaFile.count({
        where: { id: { in: proofIds }, kind: 'COMPROBANTE' },
      });
      if (found !== new Set(proofIds).size) {
        throw new BadRequestException('La foto del comprobante no es válida. Vuelve a tomarla.');
      }
    }

    return changeCents;
  }

  /**
   * Cliente del comprobante. Cédula/RUC: se valida el dígito verificador y se crea o vincula el
   * registro. Teléfono: se vincula el cliente (para clientes recurrentes) pero el comprobante va a
   * "Consumidor final", como exige el SRI. Sobre el límite configurado hay que identificar con
   * cédula o RUC.
   */
  /** Valida y guarda los datos del cliente del comprobante (también para ventas de tienda). */
  async resolveCustomer(input: CustomerInput, totalCents: number, limitCents: number) {
    const overLimit = totalCents > limitCents;
    const limitMsg = `Sobre ${formatCents(limitCents)} el comprobante debe llevar cédula o RUC del cliente.`;

    if (input.idType === 'CONSUMIDOR_FINAL') {
      if (overLimit) throw new BadRequestException(limitMsg);
      return {
        record: null as Customer | null,
        invoice: this.finalConsumer(null),
      };
    }

    const raw = input.idNumber.replace(/[\s-]/g, '');
    const name = input.name?.trim() || null;
    const email = input.email?.trim().toLowerCase() || null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new BadRequestException('El correo no es válido.');
    }

    if (input.idType === 'TELEFONO') {
      if (!validarTelefonoEc(raw))
        throw new BadRequestException('El teléfono no es válido (ej.: 0991234567).');
      if (overLimit) throw new BadRequestException(limitMsg);
      const record = await this.upsertCustomer(
        { phone: raw },
        { idType: 'TELEFONO', phone: raw, name, email },
      );
      return { record, invoice: this.finalConsumer(record) };
    }

    if (input.idType === 'CEDULA' && !validarCedula(raw)) {
      throw new BadRequestException('La cédula no es válida (revisa el dígito verificador).');
    }
    if (input.idType === 'RUC' && !validarRuc(raw)) {
      throw new BadRequestException('El RUC no es válido (revisa el dígito verificador).');
    }
    const existing = await this.tp.db.customer.findFirst({ where: { idNumber: raw } });
    if (!existing && !name) {
      throw new BadRequestException('Cliente nuevo: escribe su nombre o razón social.');
    }
    const phone = input.phone?.replace(/[\s-]/g, '') || null;
    if (phone && !validarTelefonoEc(phone))
      throw new BadRequestException('El teléfono no es válido.');
    const record = await this.upsertCustomer(
      { idNumber: raw },
      { idType: input.idType, idNumber: raw, name, email, phone },
    );
    return {
      record,
      invoice: {
        customerIdType: input.idType,
        customerIdNumber: raw,
        customerName: record.name ?? name ?? '',
        customerEmail: record.email,
        customerPhone: record.phone,
      },
    };
  }

  private finalConsumer(record: Customer | null) {
    return {
      customerIdType: 'CONSUMIDOR_FINAL' as const,
      customerIdNumber: CONSUMIDOR_FINAL_ID,
      customerName: 'CONSUMIDOR FINAL',
      customerEmail: record?.email ?? null,
      customerPhone: record?.phone ?? null,
    };
  }

  private async upsertCustomer(
    where: { idNumber?: string; phone?: string },
    data: {
      idType: Customer['idType'];
      idNumber?: string;
      phone?: string | null;
      name: string | null;
      email: string | null;
    },
  ): Promise<Customer> {
    const existing = await this.tp.db.customer.findFirst({ where });
    // Solo se actualiza lo que se escribió; no se borran datos guardados.
    const patch: Prisma.CustomerUncheckedUpdateInput = {};
    if (data.name) patch.name = data.name;
    if (data.email) patch.email = data.email;
    if (data.phone && !existing?.phone) patch.phone = data.phone;
    if (existing) {
      return Object.keys(patch).length > 0
        ? this.tp.db.customer.update({ where: { id: existing.id }, data: patch })
        : existing;
    }
    try {
      return await this.tp.db.customer.create({
        data: {
          restaurantId: requireRestaurantId(),
          idType: data.idType,
          idNumber: data.idNumber ?? null,
          phone: data.phone ?? null,
          name: data.name,
          email: data.email,
        },
      });
    } catch (e) {
      // El teléfono ya pertenece a otro cliente: se crea sin repetirlo.
      if (!isUniqueViolation(e, 'phone')) throw e;
      return this.tp.db.customer.create({
        data: {
          restaurantId: requireRestaurantId(),
          idType: data.idType,
          idNumber: data.idNumber ?? null,
          phone: null,
          name: data.name,
          email: data.email,
        },
      });
    }
  }

  // ─────────────────────────── Clientes y comprobante ───────────────────────────

  async lookupCustomer(q: string): Promise<CustomerDto | null> {
    const v = q.replace(/[\s-]/g, '');
    if (v.length < 7) return null;
    const c = await this.tp.db.customer.findFirst({
      where: { OR: [{ idNumber: v }, { phone: v }] },
    });
    if (!c) return null;
    const stats = await this.tp.db.bill.aggregate({
      where: { customerId: c.id, status: 'PAGADA' },
      _count: true,
      _sum: { totalCents: true },
      _max: { paidAt: true },
    });
    return {
      id: c.id,
      idType: c.idType,
      idNumber: c.idNumber,
      phone: c.phone,
      name: c.name,
      email: c.email,
      visits: stats._count,
      totalSpentCents: stats._sum.totalCents ?? 0,
      lastVisitAt: stats._max.paidAt?.toISOString() ?? null,
    };
  }

  async invoice(id: string): Promise<InvoiceDto> {
    const inv = await this.tp.db.invoice.findUnique({
      where: { id },
      include: {
        bill: {
          include: {
            ...BILL_INCLUDE,
            order: {
              include: {
                table: true,
                items: {
                  where: { status: { not: 'CANCELADO' }, parentItemId: null },
                  orderBy: { createdAt: 'asc' },
                },
              },
            },
            paidBy: { select: { name: true } },
          },
        },
        creditNote: {
          include: { invoice: { select: { number: true } }, createdBy: { select: { name: true } } },
        },
        electronic: true,
      },
    });
    if (!inv) throw new NotFoundException('No se encontró el comprobante.');
    const r = await this.restaurant();
    const b = inv.bill;
    // En partes iguales se detalla todo el consumo de la mesa (la parte es una fracción).
    const items = (b.splitMode === 'IGUALES' ? b.order.items : b.items).map((i) => ({
      id: i.id,
      dishName: i.dishName,
      options: i.optionsLabel,
      quantity: i.quantity,
      unitPriceCents: i.unitPriceCents,
      status: i.status,
    }));
    return {
      id: inv.id,
      number: inv.number,
      provider: inv.provider,
      issuedAt: inv.issuedAt.toISOString(),
      restaurant: {
        name: r.name,
        legalName: r.legalName,
        ruc: r.ruc,
        address: r.address,
        phone: r.phone,
        mainAddress: r.mainAddress,
        keepsAccounting: r.keepsAccounting,
        specialTaxpayer: r.specialTaxpayer,
        regimeLegend: TAX_REGIME_LEGENDS[r.taxRegime as TaxRegime] ?? '',
      },
      creditNote: inv.creditNote ? toCreditNoteDto(inv.creditNote) : null,
      customer: {
        idType: inv.customerIdType,
        idNumber: inv.customerIdNumber,
        name: inv.customerName,
        aNombreDe: inv.aNombreDe,
        email: inv.customerEmail,
        phone: inv.customerPhone,
      },
      tableName: b.order.table.name,
      orderNumber: b.order.number,
      partNumber: b.partNumber,
      partsCount: b.partsCount,
      splitMode: b.splitMode,
      items,
      totals: totalsOf(b),
      ivaRateBp: b.ivaRateBp,
      serviceRateBp: b.serviceRateBp,
      discountReason: b.discountReason,
      payments: b.payments.map((p) => ({
        id: p.id,
        method: p.method,
        amountCents: p.amountCents,
        receivedCents: p.receivedCents,
        changeCents: p.changeCents,
        reference: p.reference,
        payerName: p.payerName,
        proofMediaId: p.proofMediaId,
      })),
      cashierName: b.paidBy?.name ?? '',
      electronic: electronicInfo(inv.electronic),
    };
  }

  // ─────────────────────────── Auxiliares ───────────────────────────

  private restaurant() {
    return this.tp.db.restaurant.findFirstOrThrow();
  }

  private async billDto(id: string): Promise<BillDto> {
    const b = await this.tp.db.bill.findUniqueOrThrow({ where: { id }, include: BILL_INCLUDE });
    return this.toBillDto(b, []);
  }

  private toBillDto(b: BillWith, allItems: BillDto['items']): BillDto {
    return {
      id: b.id,
      orderId: b.orderId,
      status: b.status,
      splitMode: b.splitMode,
      partNumber: b.partNumber,
      partsCount: b.partsCount,
      ...totalsOf(b),
      discountType: b.discountType,
      discountValue: b.discountValue,
      discountReason: b.discountReason,
      discountByName: b.discountBy?.name ?? null,
      items:
        b.splitMode === 'IGUALES' && allItems.length > 0
          ? allItems
          : b.items.map((i) => ({
              id: i.id,
              dishName: i.dishName,
              options: i.optionsLabel,
              quantity: i.quantity,
              unitPriceCents: i.unitPriceCents,
              status: i.status,
            })),
      payments: b.payments.map((p) => ({
        id: p.id,
        method: p.method,
        amountCents: p.amountCents,
        receivedCents: p.receivedCents,
        changeCents: p.changeCents,
        reference: p.reference,
        payerName: p.payerName,
        proofMediaId: p.proofMediaId,
      })),
      invoiceId: b.invoice?.id ?? null,
      invoiceNumber: b.invoice?.number ?? null,
      paidAt: b.paidAt?.toISOString() ?? null,
    };
  }

  private notifyOrder(orderId: string, tableId: string): void {
    const payload: OrderUpdatedPayload = { orderId, tableId };
    this.realtime.toRestaurant(SocketEvents.ORDER_UPDATED, payload);
  }
}

export type { Tx };

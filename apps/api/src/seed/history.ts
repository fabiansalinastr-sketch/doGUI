import {
  calculateBill,
  cedulaCheckDigit,
  CONSUMIDOR_FINAL_ID,
  DomainEventType,
  validarCedula,
  validarRuc,
  type BillSettings,
  type DiscountInput,
} from '@dogui/shared';
import { type PayMethod, type Prisma } from '@prisma/client';
import {
  CANCEL_REASONS_PENDING,
  CANCEL_REASONS_PREPARING,
  COMPANY_NAMES,
  FIRST_NAMES,
  LAST_NAMES,
  type StationKey,
} from './data';
import { type Rng } from './random';
import { addDays, addMinutes, localTime, weekday } from './time';

export interface HistoryDish {
  id: string;
  name: string;
  category: string;
  stationId: string;
  stationKey: StationKey;
  priceCents: number;
  popularity: number;
}

export interface HistoryContext {
  rng: Rng;
  restaurantId: string;
  settings: BillSettings & { consumidorFinalLimitCents: number };
  establishment: string;
  emissionPoint: string;
  users: Record<'dueno' | 'mesero1' | 'mesero2' | 'cocina' | 'parrilla' | 'cajero', string>;
  dishes: HistoryDish[];
  tables: { id: string; capacity: number }[];
  days: number;
  now: Date;
  todayKey: string;
}

export interface HistoryData {
  customers: Prisma.CustomerCreateManyInput[];
  cashSessions: Prisma.CashSessionCreateManyInput[];
  orders: Prisma.OrderCreateManyInput[];
  rounds: Prisma.OrderRoundCreateManyInput[];
  bills: Prisma.BillCreateManyInput[];
  items: Prisma.OrderItemCreateManyInput[];
  payments: Prisma.PaymentCreateManyInput[];
  invoices: Prisma.InvoiceCreateManyInput[];
  events: Prisma.DomainEventCreateManyInput[];
  orderSeq: number;
  invoiceSeq: number;
}

/** Pedidos base por día de la semana (domingo … sábado). */
const ORDERS_BY_WEEKDAY = [30, 13, 16, 18, 22, 34, 40];
/** Peso de cada hora local entre 11:00 y 21:00 (almuerzo y cena). */
const HOURS = [11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21];
const HOUR_WEIGHTS = [6, 15, 17, 11, 5, 3, 4, 8, 12, 10, 4];

interface SeedCustomer {
  id: string;
  idType: 'CEDULA' | 'RUC' | 'TELEFONO';
  idNumber: string | null;
  phone: string | null;
  name: string;
  email: string | null;
}

function genCedula(rng: Rng): string {
  const first9 = `${String(rng.int(1, 24)).padStart(2, '0')}${rng.int(0, 5)}${rng.digits(6)}`;
  return `${first9}${cedulaCheckDigit(first9)}`;
}

function genRucSociedad(rng: Rng): string {
  const coefs = [4, 3, 2, 7, 6, 5, 4, 3, 2];
  for (;;) {
    const first9 = `099${rng.digits(6)}`;
    const sum = coefs.reduce((acc, c, i) => acc + c * Number(first9[i]), 0);
    const r = sum % 11;
    const check = r === 0 ? 0 : 11 - r;
    if (check === 10) continue;
    return `${first9}${check}001`;
  }
}

function slug(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]+/g, '.');
}

function buildCustomers(ctx: HistoryContext): SeedCustomer[] {
  const { rng } = ctx;
  const out: SeedCustomer[] = [];
  const usedIds = new Set<string>();
  const usedPhones = new Set<string>();
  const uniquePhone = () => {
    let p: string;
    do p = `09${rng.int(5, 9)}${rng.digits(7)}`;
    while (usedPhones.has(p));
    usedPhones.add(p);
    return p;
  };

  for (let i = 0; i < 180; i++) {
    let ced: string;
    do ced = genCedula(rng);
    while (usedIds.has(ced));
    usedIds.add(ced);
    if (!validarCedula(ced)) throw new Error(`Cédula generada inválida: ${ced}`);
    const first = rng.pick(FIRST_NAMES);
    const last1 = rng.pick(LAST_NAMES);
    const last2 = rng.pick(LAST_NAMES);
    const name = `${first} ${last1} ${last2}`;
    out.push({
      id: rng.uuid(),
      idType: 'CEDULA',
      idNumber: ced,
      phone: rng.chance(0.7) ? uniquePhone() : null,
      name,
      email: rng.chance(0.5) ? `${slug(first)}.${slug(last1)}${rng.int(1, 99)}@correo.test` : null,
    });
  }
  for (const company of COMPANY_NAMES) {
    const ruc = genRucSociedad(rng);
    if (!validarRuc(ruc)) throw new Error(`RUC generado inválido: ${ruc}`);
    out.push({
      id: rng.uuid(),
      idType: 'RUC',
      idNumber: ruc,
      phone: null,
      name: company,
      email: `facturacion@${slug(company).split('.')[0]}.test`,
    });
  }
  for (let i = 0; i < 5; i++) {
    out.push({
      id: rng.uuid(),
      idType: 'TELEFONO',
      idNumber: null,
      phone: uniquePhone(),
      name: `${rng.pick(FIRST_NAMES)} ${rng.pick(LAST_NAMES)}`,
      email: null,
    });
  }
  return out;
}

/** Efectivo: el cliente paga con un billete "redondo" y se le da vuelto. */
function cashReceived(rng: Rng, amount: number): number {
  const options = [100, 500, 1000, 2000].map((step) => Math.ceil(amount / step) * step);
  options.push(amount);
  return rng.pick(options.filter((v) => v >= amount));
}

export function generateHistory(ctx: HistoryContext): HistoryData {
  const { rng, restaurantId, users, settings } = ctx;
  const data: HistoryData = {
    customers: [],
    cashSessions: [],
    orders: [],
    rounds: [],
    bills: [],
    items: [],
    payments: [],
    invoices: [],
    events: [],
    orderSeq: 0,
    invoiceSeq: 0,
  };

  const customers = buildCustomers(ctx);
  data.customers = customers.map((c) => ({ ...c, restaurantId }));
  // Unos pocos clientes concentran la mayoría de visitas (clientes recurrentes).
  // Con 180+ clientes y este peso, el más fiel viene ~2 veces por semana.
  const customerWeights = customers.map((_, i) => 1 / Math.pow(i + 1, 0.45));

  const waiters = [users.mesero1, users.mesero2];
  const event = (type: string, createdAt: Date, actorId: string | null, payload: object) =>
    data.events.push({
      id: rng.uuid(),
      restaurantId,
      type,
      actorId,
      createdAt,
      payload: payload as Prisma.InputJsonValue,
    });

  for (let offset = ctx.days; offset >= 0; offset--) {
    const dayKey = addDays(ctx.todayKey, -offset);
    const isToday = offset === 0;
    const openAt = localTime(dayKey, 10 * 60 + 45);
    if (openAt > ctx.now) continue;

    const sessionId = rng.uuid();
    const totals: Record<PayMethod, number> = { EFECTIVO: 0, TARJETA: 0, TRANSFERENCIA: 0 };
    let lastPaidAt = openAt;
    const openingCents = 5000;

    const base = ORDERS_BY_WEEKDAY[weekday(dayKey)]!;
    const count = Math.round(base * (0.8 + rng.next() * 0.4));
    const starts = Array.from({ length: count }, () => {
      const hour = rng.weighted(HOURS, HOUR_WEIGHTS);
      return localTime(dayKey, hour * 60 + rng.int(0, 59));
    }).sort((a, b) => a.getTime() - b.getTime());

    event(DomainEventType.CAJA_ABIERTA, openAt, users.cajero, {
      cashSessionId: sessionId,
      openingCents,
    });

    for (const openedAt of starts) {
      // Si el pedido se descarta (ver `continue` más abajo), se descartan también sus eventos.
      const eventsMark = data.events.length;
      const table = rng.pick(ctx.tables);
      const waiterId = rng.pick(waiters);
      const guests = rng.int(1, table.capacity);
      const orderId = rng.uuid();
      const orderItems: Prisma.OrderItemCreateManyInput[] = [];
      const orderRounds: Prisma.OrderRoundCreateManyInput[] = [];
      let lastDelivered = openedAt;

      const roundsCount = rng.chance(0.3) ? 2 : 1;
      let sentAt = addMinutes(openedAt, rng.int(2, 6));
      for (let r = 1; r <= roundsCount; r++) {
        if (r > 1) sentAt = addMinutes(lastDelivered, rng.int(10, 30));
        const roundId = rng.uuid();
        orderRounds.push({
          id: roundId,
          restaurantId,
          orderId,
          clientId: rng.uuid(),
          number: r,
          sentAt,
          sentById: waiterId,
        });

        const distinct = r === 1 ? rng.int(1, Math.min(5, guests + 2)) : rng.int(1, 2);
        const chosen = new Set<HistoryDish>();
        while (chosen.size < distinct) {
          chosen.add(
            rng.weighted(
              ctx.dishes,
              ctx.dishes.map((d) => d.popularity),
            ),
          );
        }

        for (const dish of chosen) {
          const isDrink = dish.category === 'Bebidas';
          const quantity = isDrink ? rng.int(1, guests) : rng.int(1, Math.min(2, guests));
          const cook = dish.stationKey === 'parrilla' ? users.parrilla : users.cocina;
          const preparingAt = addMinutes(sentAt, rng.int(1, 3));
          // ~6 % de los platos se demora más que la alerta de cocina.
          const prepMinutes = rng.chance(0.06)
            ? rng.int(15, 26)
            : dish.stationKey === 'parrilla'
              ? rng.int(8, 13)
              : rng.int(4, 10);
          const readyAt = addMinutes(preparingAt, prepMinutes);
          const deliveredAt = addMinutes(readyAt, rng.int(1, 4));

          const item: Prisma.OrderItemCreateManyInput = {
            id: rng.uuid(),
            restaurantId,
            orderId,
            roundId,
            clientId: rng.uuid(),
            dishId: dish.id,
            stationId: dish.stationId,
            dishName: dish.name,
            unitPriceCents: dish.priceCents,
            quantity,
            notes: rng.chance(0.12)
              ? rng.pick(['Sin cebolla', 'Sin ají', 'Término medio', 'Bien cocido', 'Para llevar'])
              : null,
            status: 'ENTREGADO',
            createdAt: sentAt,
            createdById: waiterId,
            preparingAt,
            preparingById: cook,
            readyAt,
            readyById: cook,
            deliveredAt,
            deliveredById: waiterId,
          };

          if (rng.chance(0.035)) {
            const whilePending = rng.chance(0.5);
            const cancelledAt = whilePending ? addMinutes(sentAt, 1) : addMinutes(preparingAt, 3);
            const by = whilePending ? waiterId : rng.pick([users.cajero, users.dueno]);
            Object.assign(item, {
              status: 'CANCELADO',
              preparingAt: whilePending ? null : preparingAt,
              preparingById: whilePending ? null : cook,
              readyAt: null,
              readyById: null,
              deliveredAt: null,
              deliveredById: null,
              cancelledAt,
              cancelledById: by,
              cancelReason: rng.pick(
                whilePending ? CANCEL_REASONS_PENDING : CANCEL_REASONS_PREPARING,
              ),
            });
            event(DomainEventType.ITEM_CANCELADO, cancelledAt, by, {
              orderId,
              itemId: item.id,
              dishName: dish.name,
              quantity,
              reason: item.cancelReason,
              previousStatus: whilePending ? 'PENDIENTE' : 'EN_PREPARACION',
            });
          } else {
            event(DomainEventType.ITEM_LISTO, readyAt, cook, {
              orderId,
              itemId: item.id,
              stationId: dish.stationId,
              prepSeconds: prepMinutes * 60,
            });
            if (deliveredAt > lastDelivered) lastDelivered = deliveredAt;
          }
          orderItems.push(item);
        }
      }

      // Garantiza al menos un ítem cobrable.
      const billable = orderItems.filter((i) => i.status !== 'CANCELADO');
      const billRequestedAt = addMinutes(lastDelivered, rng.int(8, 25));
      const paidAt = addMinutes(billRequestedAt, rng.int(2, 6));
      if (billable.length === 0 || (isToday && paidAt > addMinutes(ctx.now, -5))) {
        data.events.length = eventsMark;
        continue;
      }

      // Descuento ocasional.
      let discount: DiscountInput | null = null;
      let discountReason: string | null = null;
      let discountById: string | null = null;
      const gross = billable.reduce((s, i) => s + i.unitPriceCents * i.quantity, 0);
      if (gross > 1000 && rng.chance(0.06)) {
        if (rng.chance(0.5)) {
          discount = { type: 'PORCENTAJE', value: 1000 };
          discountReason = 'Cliente frecuente';
          discountById = users.dueno;
        } else {
          discount = { type: 'MONTO', value: 200 };
          discountReason = 'Compensación por demora';
          discountById = users.cajero;
        }
      }
      const t = calculateBill(billable, settings, discount);

      // Cliente: sobre el límite es obligatorio identificarlo.
      const mustIdentify = t.totalCents > settings.consumidorFinalLimitCents;
      let customer =
        mustIdentify || rng.chance(0.4) ? rng.weighted(customers, customerWeights) : null;
      // Sobre el límite hace falta cédula o RUC (un teléfono no basta para el SRI).
      while (mustIdentify && customer?.idType === 'TELEFONO') {
        customer = rng.weighted(customers, customerWeights);
      }
      const invoiceAsFinalConsumer = !customer || customer.idType === 'TELEFONO';

      if (paidAt > lastPaidAt) lastPaidAt = paidAt;
      data.orderSeq += 1;
      const orderNumber = data.orderSeq;
      const billId = rng.uuid();
      for (const it of orderItems) if (it.status !== 'CANCELADO') it.billId = billId;

      data.orders.push({
        id: orderId,
        restaurantId,
        clientId: rng.uuid(),
        number: orderNumber,
        tableId: table.id,
        waiterId,
        status: 'CERRADO',
        guests,
        openedAt,
        billRequestedAt,
        closedAt: paidAt,
        createdAt: openedAt,
      });
      data.rounds.push(...orderRounds);
      data.items.push(...orderItems);
      data.bills.push({
        id: billId,
        restaurantId,
        orderId,
        cashSessionId: sessionId,
        customerId: customer?.id ?? null,
        status: 'PAGADA',
        splitMode: 'NINGUNA',
        ivaRateBp: settings.ivaRateBp,
        pricesIncludeIva: settings.pricesIncludeIva,
        serviceRateBp: settings.serviceEnabled ? settings.serviceRateBp : 0,
        grossCents: t.grossCents,
        discountType: discount?.type ?? null,
        discountValue: discount?.value ?? null,
        discountCents: t.discountCents,
        discountReason,
        discountById,
        baseCents: t.baseCents,
        ivaCents: t.ivaCents,
        serviceCents: t.serviceCents,
        totalCents: t.totalCents,
        createdAt: billRequestedAt,
        paidAt,
        paidById: users.cajero,
      });

      event(DomainEventType.PEDIDO_CREADO, openedAt, waiterId, {
        orderId,
        number: orderNumber,
        tableId: table.id,
        guests,
      });
      if (discount) {
        event(DomainEventType.DESCUENTO_APLICADO, paidAt, discountById, {
          billId,
          type: discount.type,
          value: discount.value,
          discountCents: t.discountCents,
          reason: discountReason,
        });
      }

      // Pagos (10 % mixtos efectivo + tarjeta).
      const parts: { method: PayMethod; amount: number }[] = [];
      if (t.totalCents >= 1500 && rng.chance(0.1)) {
        const cash = Math.floor((t.totalCents * 0.4) / 500) * 500 || 500;
        parts.push(
          { method: 'EFECTIVO', amount: cash },
          { method: 'TARJETA', amount: t.totalCents - cash },
        );
      } else {
        parts.push({
          method: rng.weighted<PayMethod>(['EFECTIVO', 'TARJETA', 'TRANSFERENCIA'], [50, 35, 15]),
          amount: t.totalCents,
        });
      }
      for (const p of parts) {
        const received = p.method === 'EFECTIVO' ? cashReceived(rng, p.amount) : null;
        const paymentId = rng.uuid();
        data.payments.push({
          id: paymentId,
          restaurantId,
          billId,
          cashSessionId: sessionId,
          method: p.method,
          amountCents: p.amount,
          receivedCents: received,
          changeCents: received === null ? null : received - p.amount,
          reference:
            p.method === 'TARJETA'
              ? `VOUCHER-${rng.digits(6)}`
              : p.method === 'TRANSFERENCIA'
                ? `TRF-${rng.digits(8)}`
                : null,
          createdById: users.cajero,
          createdAt: paidAt,
        });
        totals[p.method] += p.amount;
        event(DomainEventType.PAGO_REGISTRADO, paidAt, users.cajero, {
          billId,
          paymentId,
          method: p.method,
          amountCents: p.amount,
        });
      }

      data.invoiceSeq += 1;
      const number = `${ctx.establishment}-${ctx.emissionPoint}-${String(data.invoiceSeq).padStart(9, '0')}`;
      data.invoices.push({
        id: rng.uuid(),
        restaurantId,
        billId,
        customerId: customer?.id ?? null,
        number,
        sequential: data.invoiceSeq,
        provider: 'SIMULADO',
        customerIdType: invoiceAsFinalConsumer ? 'CONSUMIDOR_FINAL' : customer!.idType,
        customerIdNumber: invoiceAsFinalConsumer ? CONSUMIDOR_FINAL_ID : customer!.idNumber!,
        customerName: invoiceAsFinalConsumer ? 'CONSUMIDOR FINAL' : customer!.name,
        customerEmail: customer?.email ?? null,
        customerPhone: customer?.phone ?? null,
        issuedAt: paidAt,
      });
      event(DomainEventType.COMPROBANTE_EMITIDO, paidAt, users.cajero, {
        billId,
        number,
        totalCents: t.totalCents,
      });
    }

    // Caja del día: abierta hoy, cerrada los días anteriores (a veces con diferencia).
    const session: Prisma.CashSessionCreateManyInput = {
      id: sessionId,
      restaurantId,
      status: 'ABIERTA',
      openedById: users.cajero,
      openedAt: openAt,
      openingCents,
    };
    if (!isToday) {
      const expected = openingCents + totals.EFECTIVO;
      const roll = rng.next();
      const diff = roll < 0.7 ? 0 : roll < 0.85 ? -rng.int(1, 12) * 25 : rng.int(1, 6) * 25;
      // La caja se cierra después del último cobro del día.
      const earliestClose = localTime(dayKey, 21 * 60 + 45);
      const afterLastPayment = addMinutes(lastPaidAt, rng.int(10, 20));
      const closedAt = afterLastPayment > earliestClose ? afterLastPayment : earliestClose;
      Object.assign(session, {
        status: 'CERRADA',
        closedById: users.cajero,
        closedAt,
        totalsByMethod: totals,
        expectedCashCents: expected,
        countedCashCents: expected + diff,
        differenceCents: diff,
        notes: diff === 0 ? null : diff < 0 ? 'Faltante en efectivo' : 'Sobrante en efectivo',
      });
      event(DomainEventType.CAJA_CERRADA, closedAt, users.cajero, {
        cashSessionId: sessionId,
        totalsByMethod: totals,
        expectedCashCents: expected,
        countedCashCents: expected + diff,
        differenceCents: diff,
      });
    }
    data.cashSessions.push(session);
  }

  return data;
}

import { type Prisma, type Restaurant } from '@prisma/client';
import {
  type Ambiente,
  type Comprador,
  type DatosFactura,
  type DatosNotaCredito,
  type Emisor,
  facturaXml,
  type Linea,
  notaCreditoXml,
  type Regimen,
  type TarifaTotal,
} from './comprobantes';

/**
 * Arma el XML (sin firmar) de un comprobante electrónico a partir de lo guardado: la cuenta del
 * restaurante o la venta de la tienda, y su anulación. Los montos salen tal cual se cobraron.
 */

type Db = Prisma.TransactionClient;
type Doc = {
  restaurantId: string;
  kind: string;
  accessKey: string;
  sequential: number;
  environment: string;
  issuedAt: Date;
  invoiceId: string | null;
  creditNoteId: string | null;
  saleId: string | null;
  voidSaleId: string | null;
  subscriptionPaymentId?: string | null;
};

export class DatosError extends Error {}

const FORMA_PAGO: Record<string, string> = {
  EFECTIVO: '01',
  TARJETA: '19',
  TRANSFERENCIA: '20',
  OTRO: '20',
};

export function emisorDe(r: Restaurant): Emisor {
  const faltan: string[] = [];
  if (!/^\d{10}001$/.test(r.ruc ?? '')) faltan.push('RUC (13 dígitos)');
  const razon = (r.legalName || r.name || '').trim();
  if (!razon) faltan.push('razón social');
  const matriz = (r.mainAddress || r.address || '').trim();
  if (!matriz) faltan.push('dirección');
  if (faltan.length) throw new DatosError(`Faltan datos del negocio: ${faltan.join(', ')}.`);
  return {
    ruc: r.ruc!,
    razonSocial: razon,
    nombreComercial: r.name && r.name !== razon ? r.name : null,
    dirMatriz: matriz,
    dirEstablecimiento: (r.address || matriz).trim(),
    estab: r.invoiceEstablishment,
    ptoEmi: r.invoiceEmissionPoint,
    obligadoContabilidad: r.keepsAccounting,
    contribuyenteEspecial: r.specialTaxpayer?.trim() || null,
    regimen: (['GENERAL', 'RIMPE_EMPRENDEDOR', 'RIMPE_NEGOCIO_POPULAR'].includes(r.taxRegime)
      ? r.taxRegime
      : 'GENERAL') as Regimen,
  };
}

export function compradorDe(c: {
  customerIdType: string;
  customerIdNumber: string;
  customerName: string;
  customerEmail: string | null;
  customerPhone: string | null;
}): Comprador {
  const extra = { email: c.customerEmail, telefono: c.customerPhone };
  if (c.customerIdType === 'RUC') {
    return {
      tipo: '04',
      identificacion: c.customerIdNumber,
      razonSocial: c.customerName,
      ...extra,
    };
  }
  if (c.customerIdType === 'CEDULA') {
    return {
      tipo: '05',
      identificacion: c.customerIdNumber,
      razonSocial: c.customerName,
      ...extra,
    };
  }
  return {
    tipo: '07',
    identificacion: '9999999999999',
    razonSocial: 'CONSUMIDOR FINAL',
    ...extra,
  };
}

function tarifasDe(json: unknown, fallback: TarifaTotal): TarifaTotal[] {
  return Array.isArray(json) ? (json as TarifaTotal[]) : [fallback];
}

/** Pagos para el SRI: deben sumar el total; si no cuadran, uno solo con el método principal. */
function pagosDe(
  pagos: { method: string; amountCents: number }[],
  totalCents: number,
): { formaPago: string; totalCents: number }[] {
  const by = new Map<string, number>();
  for (const p of pagos) {
    const f = FORMA_PAGO[p.method] ?? '20';
    by.set(f, (by.get(f) ?? 0) + p.amountCents);
  }
  const list = [...by.entries()].map(([formaPago, c]) => ({ formaPago, totalCents: c }));
  if (list.reduce((a, p) => a + p.totalCents, 0) === totalCents) return list;
  const main = list.sort((a, b) => b.totalCents - a.totalCents)[0]?.formaPago ?? '01';
  return [{ formaPago: main, totalCents }];
}

/** Líneas de una cuenta del restaurante (partes iguales: una línea por tarifa). */
async function lineasCuenta(
  db: Db,
  billId: string,
): Promise<{
  bill: Prisma.BillGetPayload<{ include: { payments: true } }>;
  lineas: Linea[];
  tarifas: TarifaTotal[];
}> {
  const bill = await db.bill.findUniqueOrThrow({
    where: { id: billId },
    include: { payments: true },
  });
  const tarifas = tarifasDe(bill.taxBreakdown, {
    ivaRateBp: bill.ivaRateBp,
    grossCents: bill.grossCents,
    baseCents: bill.baseCents,
    ivaCents: bill.ivaCents,
  });
  const agrupadas = (): Linea[] =>
    tarifas
      .filter((t) => t.grossCents > 0)
      .map((t) => ({
        codigo: 'CONSUMO',
        descripcion:
          bill.partsCount > 1
            ? `Consumo (parte ${bill.partNumber} de ${bill.partsCount})`
            : 'Consumo',
        cantidad: 1,
        brutoCents: t.grossCents,
        ivaRateBp: t.ivaRateBp,
      }));
  if (bill.splitMode === 'IGUALES') return { bill, lineas: agrupadas(), tarifas };
  const items = await db.orderItem.findMany({
    where: { billId, status: { not: 'CANCELADO' }, parentItemId: null },
    orderBy: { createdAt: 'asc' },
  });
  const lineas: Linea[] = items.map((i) => ({
    codigo: i.dishId.slice(0, 8).toUpperCase(),
    descripcion: i.optionsLabel ? `${i.dishName} (${i.optionsLabel})` : i.dishName,
    cantidad: i.quantity,
    brutoCents: i.unitPriceCents * i.quantity,
    ivaRateBp: i.ivaRateBp ?? bill.ivaRateBp,
  }));
  const cuadra = tarifas.every(
    (t) =>
      lineas.filter((l) => l.ivaRateBp === t.ivaRateBp).reduce((a, l) => a + l.brutoCents, 0) ===
      t.grossCents,
  );
  return { bill, lineas: cuadra && lineas.length ? lineas : agrupadas(), tarifas };
}

async function lineasVenta(db: Db, saleId: string) {
  const sale = await db.sale.findUniqueOrThrow({
    where: { id: saleId },
    include: {
      items: { orderBy: { id: 'asc' } },
      payments: true,
      layaway: { include: { payments: true } },
    },
  });
  const tarifas = tarifasDe(sale.taxBreakdown, {
    ivaRateBp: sale.ivaRateBp,
    grossCents: sale.grossCents,
    baseCents: sale.baseCents,
    ivaCents: sale.ivaCents,
  });
  const lineas: Linea[] = sale.items.map((i) => ({
    codigo: i.barcode || (i.variantId ? i.variantId.slice(0, 8).toUpperCase() : 'ENVIO'),
    descripcion: i.variantLabel ? `${i.productName} ${i.variantLabel}` : i.productName,
    cantidad: i.quantity,
    brutoCents: i.unitPriceCents * i.quantity,
    ivaRateBp: i.ivaRateBp,
  }));
  return { sale, lineas, tarifas };
}

export async function xmlDe(db: Db, doc: Doc): Promise<string> {
  const ambiente = doc.environment as Ambiente;
  const base = {
    ambiente,
    claveAcceso: doc.accessKey,
    secuencial: doc.sequential,
    fechaEmision: doc.issuedAt,
  };

  // Factura de doGui por la suscripción: emisor = cuenta de doGui (doc.restaurantId), comprador =
  // el negocio que pagó (fijado al registrar el pago). Precio con IVA incluido.
  if (doc.subscriptionPaymentId) {
    const p = await db.subscriptionPayment.findUniqueOrThrow({
      where: { id: doc.subscriptionPaymentId },
    });
    const r = await db.restaurant.findUniqueOrThrow({ where: { id: doc.restaurantId } });
    const ivaRateBp = Math.round((p.ivaCents * 10_000) / p.baseCents);
    const desde = p.periodStart.toLocaleDateString('es-EC', { timeZone: r.timezone });
    const hasta = p.periodEnd.toLocaleDateString('es-EC', { timeZone: r.timezone });
    return facturaXml({
      ...base,
      timeZone: r.timezone,
      emisor: emisorDe(r),
      comprador: compradorDe({
        customerIdType: p.buyerIdType ?? 'CONSUMIDOR_FINAL',
        customerIdNumber: p.buyerIdNumber ?? '',
        customerName: p.buyerName ?? '',
        customerEmail: p.buyerEmail,
        customerPhone: null,
      }),
      lineas: [
        {
          codigo: p.plan === 'ANUAL' ? 'DOGUI-ANUAL' : 'DOGUI-MES',
          descripcion: `Suscripción doGui, plan ${p.plan === 'ANUAL' ? 'anual' : 'mensual'} (${desde} a ${hasta})`,
          cantidad: 1,
          brutoCents: p.totalCents,
          ivaRateBp,
        },
      ],
      tarifas: [
        { ivaRateBp, grossCents: p.totalCents, baseCents: p.baseCents, ivaCents: p.ivaCents },
      ],
      pricesIncludeIva: true,
      propinaCents: 0,
      totalCents: p.totalCents,
      pagos: pagosDe([{ method: p.method, amountCents: p.totalCents }], p.totalCents),
    });
  }

  if (doc.invoiceId || doc.creditNoteId) {
    const invoice = doc.invoiceId
      ? await db.invoice.findUniqueOrThrow({ where: { id: doc.invoiceId } })
      : (
          await db.creditNote.findUniqueOrThrow({
            where: { id: doc.creditNoteId! },
            include: { invoice: true },
          })
        ).invoice;
    const r = await db.restaurant.findUniqueOrThrow({ where: { id: invoice.restaurantId } });
    const { bill, lineas, tarifas } = await lineasCuenta(db, invoice.billId);
    const comun = {
      ...base,
      timeZone: r.timezone,
      emisor: emisorDe(r),
      comprador: compradorDe(invoice),
      lineas,
      tarifas,
      pricesIncludeIva: bill.pricesIncludeIva,
    };
    if (doc.kind === 'FACTURA') {
      const d: DatosFactura = {
        ...comun,
        propinaCents: bill.serviceCents,
        totalCents: bill.totalCents,
        pagos: pagosDe(bill.payments, bill.totalCents),
      };
      return facturaXml(d);
    }
    const note = await db.creditNote.findUniqueOrThrow({ where: { id: doc.creditNoteId! } });
    const d: DatosNotaCredito = {
      ...comun,
      numDocModificado: invoice.number,
      fechaDocSustento: invoice.issuedAt,
      motivo: note.reason,
    };
    return notaCreditoXml(d);
  }

  const saleId = doc.saleId ?? doc.voidSaleId;
  if (!saleId) throw new DatosError('Comprobante sin venta asociada.');
  const { sale, lineas, tarifas } = await lineasVenta(db, saleId);
  const r = await db.restaurant.findUniqueOrThrow({ where: { id: sale.restaurantId } });
  const comun = {
    ...base,
    timeZone: r.timezone,
    emisor: emisorDe(r),
    comprador: compradorDe(sale),
    lineas,
    tarifas,
    pricesIncludeIva: sale.pricesIncludeIva,
  };
  if (doc.kind === 'FACTURA') {
    const pagos = sale.payments.length
      ? sale.payments
      : (sale.layaway?.payments ?? []).filter((p) => p.amountCents > 0);
    return facturaXml({
      ...comun,
      propinaCents: 0,
      totalCents: sale.totalCents,
      pagos: pagosDe(pagos, sale.totalCents),
    });
  }
  return notaCreditoXml({
    ...comun,
    numDocModificado: sale.number,
    fechaDocSustento: sale.createdAt,
    motivo: sale.voidReason ?? 'Anulación de la venta',
  });
}

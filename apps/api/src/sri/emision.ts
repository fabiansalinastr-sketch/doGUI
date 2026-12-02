import { type ElectronicDoc, type Prisma, type Restaurant } from '@prisma/client';
import { claveAcceso, type Ambiente } from './comprobantes';

/** Lo mínimo que se usa: sirve con la transacción del negocio o con el cliente sin filtro. */
interface Db {
  sriSettings: {
    findUnique(args: {
      where: { restaurantId: string };
      select: { environment: true; certP12: true };
    }): Promise<{ environment: string; certP12: Uint8Array | null } | null>;
  };
  electronicDoc: {
    create(args: { data: Prisma.ElectronicDocUncheckedCreateInput }): Promise<ElectronicDoc>;
  };
}

export interface NuevoComprobante {
  kind: 'FACTURA' | 'NOTA_CREDITO';
  number: string;
  sequential: number;
  issuedAt: Date;
  invoiceId?: string;
  creditNoteId?: string;
  saleId?: string;
  voidSaleId?: string;
  subscriptionPaymentId?: string;
}

/** Ambiente activo del negocio, o null si no emite al SRI (apagado o sin firma). */
export async function ambienteActivo(db: Db, restaurantId: string): Promise<Ambiente | null> {
  const s = await db.sriSettings.findUnique({
    where: { restaurantId },
    select: { environment: true, certP12: true },
  });
  if (!s || !s.certP12 || (s.environment !== 'PRUEBAS' && s.environment !== 'PRODUCCION')) {
    return null;
  }
  return s.environment;
}

/**
 * Registra el comprobante electrónico dentro de la transacción del cobro o la anulación (así no
 * queda una venta sin su comprobante). Se firma y envía después, en segundo plano.
 */
export async function registrarComprobante(
  db: Db,
  r: Pick<Restaurant, 'id' | 'ruc' | 'timezone' | 'invoiceEstablishment' | 'invoiceEmissionPoint'>,
  c: NuevoComprobante,
): Promise<ElectronicDoc | null> {
  const ambiente = await ambienteActivo(db, r.id);
  if (!ambiente) return null;
  const ruc = /^\d{13}$/.test(r.ruc ?? '') ? r.ruc! : '0000000000000';
  return db.electronicDoc.create({
    data: {
      restaurantId: r.id,
      kind: c.kind,
      number: c.number,
      sequential: c.sequential,
      accessKey: claveAcceso({
        fecha: c.issuedAt,
        timeZone: r.timezone,
        codDoc: c.kind === 'FACTURA' ? '01' : '04',
        ruc,
        ambiente,
        estab: r.invoiceEstablishment,
        ptoEmi: r.invoiceEmissionPoint,
        secuencial: c.sequential,
      }),
      environment: ambiente,
      issuedAt: c.issuedAt,
      invoiceId: c.invoiceId,
      creditNoteId: c.creditNoteId,
      saleId: c.saleId,
      voidSaleId: c.voidSaleId,
      subscriptionPaymentId: c.subscriptionPaymentId,
    },
  });
}

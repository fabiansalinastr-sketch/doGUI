import { Injectable } from '@nestjs/common';
import { type CustomerIdType } from '@dogui/shared';
import { registrarComprobante } from '../sri/emision';
import { type TenantClient } from '../tenancy/tenant-prisma.service';

type Tx = Parameters<Parameters<TenantClient['$transaction']>[0]>[0];

export interface DatosComprobante {
  restaurantId: string;
  billId: string;
  customerId: string | null;
  customerIdType: CustomerIdType;
  customerIdNumber: string;
  customerName: string;
  customerEmail: string | null;
  customerPhone: string | null;
  /** «A nombre de» (consumidor final con nombre). */
  aNombreDe?: string | null;
}

export interface ComprobanteEmitido {
  invoiceId: string;
  number: string;
}

/**
 * Emisión de comprobantes. En la fase 1 la implementación es simulada (número correlativo
 * 001-001-000000123 y registro en la base de datos). La integración real con el SRI será otra
 * implementación de esta misma clase; el resto del sistema no cambia.
 */
export abstract class FacturacionService {
  abstract emitir(datos: DatosComprobante, tx: Tx): Promise<ComprobanteEmitido>;
}

@Injectable()
export class FacturacionSimuladaService extends FacturacionService {
  async emitir(datos: DatosComprobante, tx: Tx): Promise<ComprobanteEmitido> {
    // El correlativo se incrementa dentro de la misma transacción del cobro: no hay huecos ni
    // números repetidos aunque dos cajas cobren a la vez.
    const r = await tx.restaurant.update({
      where: { id: datos.restaurantId },
      data: { invoiceSeq: { increment: 1 } },
    });
    const number = `${r.invoiceEstablishment}-${r.invoiceEmissionPoint}-${String(r.invoiceSeq).padStart(9, '0')}`;
    const invoice = await tx.invoice.create({
      data: {
        restaurantId: datos.restaurantId,
        billId: datos.billId,
        customerId: datos.customerId,
        number,
        sequential: r.invoiceSeq,
        provider: 'SIMULADO',
        customerIdType: datos.customerIdType,
        customerIdNumber: datos.customerIdNumber,
        customerName: datos.customerName,
        customerEmail: datos.customerEmail,
        customerPhone: datos.customerPhone,
        aNombreDe: datos.aNombreDe ?? null,
      },
    });
    // Con la facturación electrónica activa, queda en cola para firmarse y enviarse al SRI.
    await registrarComprobante(tx, r, {
      kind: 'FACTURA',
      number,
      sequential: r.invoiceSeq,
      issuedAt: invoice.issuedAt,
      invoiceId: invoice.id,
    });
    return { invoiceId: invoice.id, number };
  }
}

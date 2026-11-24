import { type CustomerExportDto, type OnlineOrderExportDto, TIMEZONE } from '@dogui/shared';

const SEP = ';';

function cell(v: string | number | null): string {
  if (v === null) return '';
  const s = String(v);
  // Comilla simple delante de lo que Excel tomaría por fórmula (=, +, -, @).
  const safe = /^[=+\-@\t\r]/.test(s) && typeof v === 'string' ? `'${s}` : s;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const line = (cells: (string | number | null)[]) => cells.map(cell).join(SEP);

const when = (iso: string) =>
  new Intl.DateTimeFormat('es-EC', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: TIMEZONE,
  }).format(new Date(iso));

/** Datos de un cliente en CSV para Excel (punto y coma, coma decimal y BOM UTF-8). */
export function customerExportToCsv(d: CustomerExportDto): string {
  const c = d.customer;
  const lines = [
    line(['Datos del cliente']),
    line(['Tipo de documento', c.idType]),
    line(['Documento', c.idNumber]),
    line(['Nombre', c.name]),
    line(['Teléfono', c.phone]),
    line(['Correo', c.email]),
    line(['Registrado', when(c.createdAt)]),
    line(['Exportado', when(d.exportedAt)]),
    '',
    line(['Comprobantes']),
    line(['Número', 'Fecha', 'Nombre', 'Documento', 'Correo', 'Teléfono', 'A nombre de', 'Total']),
    ...d.invoices.map((i) =>
      line([
        i.number,
        when(i.issuedAt),
        i.customerName,
        i.customerIdNumber,
        i.customerEmail,
        i.customerPhone,
        i.aNombreDe,
        (i.totalCents / 100).toFixed(2).replace('.', ','),
      ]),
    ),
    '',
    line(['Transferencias']),
    line(['Comprobante', 'Titular de la cuenta', 'Monto', 'Foto del comprobante']),
    ...d.invoices.flatMap((i) =>
      i.transfers.map((t) =>
        line([
          i.number,
          t.payerName,
          (t.amountCents / 100).toFixed(2).replace('.', ','),
          t.hasProofPhoto ? 'Sí' : 'No',
        ]),
      ),
    ),
  ];
  return '﻿' + lines.join('\r\n');
}

/** Pedidos online de una persona en CSV para Excel. */
export function onlineExportToCsv(d: OnlineOrderExportDto): string {
  const lines = [
    line(['Pedidos online de', d.phone]),
    line(['Exportado', when(d.exportedAt)]),
    '',
    line([
      'Origen',
      'Número',
      'Fecha',
      'Estado',
      'Entrega',
      'Pago',
      'Nombre',
      'Correo',
      'Dirección',
      'Referencia',
      'Zona',
      'Notas',
      'Total',
    ]),
    ...d.orders.map((o) =>
      line([
        o.kind === 'TIENDA' ? 'Tienda' : 'Restaurante',
        o.number,
        when(o.createdAt),
        o.status,
        o.delivery,
        o.payment,
        o.customerName,
        o.email,
        o.address,
        o.reference,
        o.zoneName,
        o.notes,
        (o.totalCents / 100).toFixed(2).replace('.', ','),
      ]),
    ),
  ];
  return '\uFEFF' + lines.join('\r\n');
}

/** Descarga un texto como archivo desde el navegador. */
export function downloadText(filename: string, text: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

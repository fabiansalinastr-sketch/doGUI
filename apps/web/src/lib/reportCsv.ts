import {
  PAY_METHOD_LABELS,
  PayMethod,
  type PeriodReportDto,
  TIMEZONE,
  WEEKDAY_LABELS,
} from '@dogui/shared';

/**
 * Reporte del periodo como archivo para Excel. Se usa CSV con punto y coma, montos con coma
 * decimal y BOM UTF-8: así Excel en español (Ecuador) lo abre con tildes, columnas y números
 * correctos sin importar nada. Cada sección va separada por una línea en blanco.
 */
const SEP = ';';

const money = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');

function cell(v: string | number): string {
  const s = String(v);
  // Comillas si lleva separador, comillas o saltos; y una comilla simple delante de lo que
  // Excel interpretaría como fórmula (=, +, -, @), para que nadie pueda inyectar una fórmula.
  const safe = /^[=+\-@]/.test(s) && typeof v === 'string' ? `'${s}` : s;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function rows(...lines: (string | number)[][]): string {
  return lines.map((l) => l.map(cell).join(SEP)).join('\r\n');
}

function when(iso: string): string {
  return new Intl.DateTimeFormat('es-EC', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: TIMEZONE,
  }).format(new Date(iso));
}

export function periodReportToCsv(r: PeriodReportDto, restaurantName: string): string {
  const sections = [
    rows(
      [`Reporte de ventas — ${restaurantName}`],
      ['Periodo', `${r.from} a ${r.to}`, `${r.days} días`],
      [],
      ['Indicador', 'Valor'],
      ['Ventas (USD)', money(r.totals.salesCents)],
      ['Pedidos cobrados', r.totals.orders],
      ['Ticket promedio (USD)', money(r.totals.avgTicketCents)],
      ['Comensales', r.totals.guests],
      ['Descuentos (USD)', money(r.totals.discountCents)],
      ['Platos anulados', r.totals.cancelledItems],
      ['Anulaciones (USD)', money(r.totals.cancelledCents)],
      ['Ventas del periodo anterior (USD)', money(r.previous.salesCents)],
    ),
    rows(
      ['Ventas por día'],
      ['Fecha', 'Ventas (USD)', 'Pedidos'],
      ...r.daily.map((d) => [d.date, money(d.salesCents), d.orders]),
    ),
    rows(
      ['Formas de pago'],
      ['Forma', 'Monto (USD)'],
      ...Object.values(PayMethod).map((m) => [PAY_METHOD_LABELS[m], money(r.byMethod[m])]),
    ),
    rows(
      ['Ventas por hora (hora de Ecuador)'],
      ['Hora', 'Ventas (USD)', 'Pedidos'],
      ...r.byHour.map((h) => [`${h.hour}:00`, money(h.salesCents), h.orders]),
    ),
    rows(
      ['Por día de la semana'],
      ['Día', 'Venta promedio (USD)', 'Ventas (USD)', 'Pedidos', 'Días en el periodo'],
      ...r.byWeekday.map((w) => [
        WEEKDAY_LABELS[w.weekday - 1]!,
        money(w.avgSalesCents),
        money(w.salesCents),
        w.orders,
        w.occurrences,
      ]),
    ),
    rows(
      ['Platos más vendidos'],
      ['Plato', 'Unidades', 'Ventas a precio de carta (USD)'],
      ...r.topDishes.map((d) => [d.name, d.quantity, money(d.salesCents)]),
    ),
    rows(
      ['Tiempo de preparación'],
      ['Estación', 'Platos', 'Promedio (min)'],
      ...r.stations.map((s) => [
        s.name,
        s.items,
        s.avgPrepMinutes === null ? '' : String(s.avgPrepMinutes).replace('.', ','),
      ]),
    ),
    rows(
      ['Platos anulados'],
      [
        'Fecha',
        'Mesa',
        'A nombre de',
        'Pedido',
        'Plato',
        'Cantidad',
        'Monto (USD)',
        'Motivo',
        'Por',
      ],
      ...r.cancellations.map((c) => [
        when(c.at),
        c.tableName,
        c.guestName ?? '',
        c.orderNumber,
        c.dishName,
        c.quantity,
        money(c.amountCents),
        c.reason,
        c.byName,
      ]),
    ),
    rows(
      ['Descuentos'],
      ['Fecha', 'Mesa', 'A nombre de', 'Pedido', 'Monto (USD)', 'Motivo', 'Por', 'Cobrada'],
      ...r.discounts.map((d) => [
        when(d.at),
        d.tableName,
        d.guestName ?? '',
        d.orderNumber,
        money(d.discountCents),
        d.reason,
        d.byName,
        d.paid ? 'Sí' : 'No',
      ]),
    ),
  ];
  return '﻿' + sections.join('\r\n\r\n') + '\r\n';
}

/** Descarga un texto como archivo, sin pasar por el servidor. */
export function downloadText(content: string, filename: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

import { type PeriodReportDto } from '@dogui/shared';
import { describe, expect, it } from 'vitest';
import { periodReportToCsv } from './reportCsv';

const base: PeriodReportDto = {
  from: '2026-11-01',
  to: '2026-11-02',
  days: 2,
  totals: {
    salesCents: 123456,
    orders: 10,
    avgTicketCents: 12346,
    guests: 25,
    discountCents: 500,
    cancelledCents: 0,
    cancelledItems: 0,
  },
  previous: { salesCents: 100000, orders: 8 },
  byMethod: { EFECTIVO: 100000, TARJETA: 23456, TRANSFERENCIA: 0 },
  daily: [{ date: '2026-11-01', salesCents: 123456, orders: 10 }],
  byWeekday: [],
  byHour: [],
  topDishes: [{ dishId: 'a', name: 'Seco; de "pollo"', quantity: 4, salesCents: 3000 }],
  stations: [],
  customers: { identified: 0, recurring: 0, top: [] },
  cancellations: [],
  discounts: [
    {
      billId: 'b',
      at: '2026-11-01T18:00:00Z',
      orderNumber: 7,
      tableName: 'Mesa 1',
      guestName: null,
      type: 'MONTO',
      value: 500,
      discountCents: 500,
      reason: '=HYPERLINK("http://malo")',
      byName: 'Ana',
      paid: true,
    },
  ],
};

describe('reporte para Excel', () => {
  const csv = periodReportToCsv(base, 'El Dorado');

  it('lleva BOM, punto y coma y montos con coma decimal', () => {
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toContain('Ventas (USD);1234,56');
    expect(csv).toContain('Efectivo;1000,00');
  });

  it('escapa separadores y comillas', () => {
    expect(csv).toContain('"Seco; de ""pollo""";4;30,00');
  });

  it('neutraliza fórmulas de Excel en textos escritos por personas', () => {
    expect(csv).toContain(`'=HYPERLINK(""http://malo"")`);
    expect(csv).not.toMatch(/;=HYPERLINK/);
  });
});

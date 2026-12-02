import {
  type DeliveryReportDto,
  formatCents,
  localDateKey,
  presetRange,
  REPORT_PRESET_LABELS,
  ReportPreset,
} from '@dogui/shared';
import { useState } from 'react';
import { BarList, ColumnChart, StatTile } from '@/components/charts';
import { ErrorText } from '@/components/ui';
import { useApiGet } from '@/hooks/useApi';
import { plural, shortDay } from '../panel/format';

const min = (m: number | null) =>
  m === null ? '—' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;

/**
 * Reporte de delivery del dueño: pedidos online del periodo, cuánto se vendió, tiempos de cada
 * etapa, zonas y repartidores. Sirve para tienda y restaurante (el servidor sabe cuál es).
 */
export function DeliveryReport({ restaurant }: { restaurant: boolean }) {
  const [preset, setPreset] = useState<ReportPreset>(ReportPreset.SIETE_DIAS);
  const range = presetRange(preset, localDateKey(new Date()));
  const { data: d, error } = useApiGet<DeliveryReportDto>(
    `/reports/delivery?from=${range.from}&to=${range.to}`,
  );
  const share =
    d && d.share.totalCents > 0
      ? Math.round((d.share.onlineCents / d.share.totalCents) * 100)
      : null;

  return (
    <section className="flex flex-col gap-4 rounded-2xl bg-slate-900 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-xl font-bold">Reporte</h3>
        {(Object.values(ReportPreset) as ReportPreset[]).map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={p === preset}
            onClick={() => setPreset(p)}
            className={`${p === preset ? 'btn-selected' : 'btn-secondary'} px-4 text-base`}
          >
            {REPORT_PRESET_LABELS[p]}
          </button>
        ))}
      </div>
      <ErrorText>{error}</ErrorText>
      {!d ? (
        !error && <p className="text-slate-400">Cargando…</p>
      ) : d.totals.orders === 0 ? (
        <p className="text-slate-400">Sin pedidos online en este periodo.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile label="Pedidos online" value={d.totals.orders.toLocaleString('es-EC')}>
              <p className="text-sm text-slate-400">
                {plural(d.totals.delivered, 'entregado', 'entregados')} ·{' '}
                {plural(d.totals.cancelled, 'cancelado', 'cancelados')}
              </p>
            </StatTile>
            <StatTile label="Vendido online" value={formatCents(d.totals.revenueCents)}>
              <p className="text-sm text-slate-400">
                Ticket promedio {formatCents(d.totals.avgTicketCents)}
              </p>
            </StatTile>
            <StatTile label="Cobrado por envíos" value={formatCents(d.totals.shippingCents)}>
              <p className="text-sm text-slate-400">
                {plural(d.totals.domicilio, 'a domicilio', 'a domicilio')} ·{' '}
                {plural(d.totals.retiro, 'retiro', 'retiros')}
              </p>
            </StatTile>
            <StatTile
              label="Parte online de las ventas"
              value={share === null ? '—' : `${share} %`}
            >
              <p className="text-sm text-slate-400">
                {formatCents(d.share.onlineCents)} de {formatCents(d.share.totalCents)} cobrados
              </p>
            </StatTile>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {restaurant && (
              <StatTile label="Tiempo para aceptar" value={min(d.times.acceptMinutes)} />
            )}
            {restaurant && <StatTile label="Preparación" value={min(d.times.prepMinutes)} />}
            <StatTile label="En camino" value={min(d.times.roadMinutes)}>
              <p className="text-sm text-slate-400">Desde que sale hasta que entrega</p>
            </StatTile>
            <StatTile label="Pedido → entrega" value={min(d.times.totalMinutes)}>
              <p className="text-sm text-slate-400">Promedio total</p>
            </StatTile>
          </div>

          {d.days > 1 && (
            <div className="rounded-2xl bg-slate-950/60 p-4">
              <h4 className="mb-2 font-semibold">Pedidos por día</h4>
              <ColumnChart
                label="Pedidos online por día"
                format={(v) => plural(v, 'pedido', 'pedidos')}
                formatAxis={(v) => String(v)}
                data={d.daily.map((x) => ({
                  key: x.date,
                  label: shortDay(x.date),
                  value: x.orders,
                  details: [`Entregado: ${formatCents(x.revenueCents)}`],
                }))}
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-2xl bg-slate-950/60 p-4">
              <h4 className="mb-3 font-semibold">Zonas</h4>
              {d.byZone.length === 0 ? (
                <p className="text-slate-400">Sin entregas a domicilio.</p>
              ) : (
                <BarList
                  label="Entregas por zona"
                  rows={d.byZone.map((z) => ({
                    key: z.zone,
                    name: z.zone,
                    value: z.orders,
                    valueLabel: plural(z.orders, 'entrega', 'entregas'),
                    detail: `${formatCents(z.revenueCents)} · envíos ${formatCents(z.shippingCents)}`,
                  }))}
                />
              )}
            </div>
            <div className="rounded-2xl bg-slate-950/60 p-4">
              <h4 className="mb-3 font-semibold">Repartidores</h4>
              {d.byDriver.length === 0 ? (
                <p className="text-slate-400">Sin entregas con repartidor.</p>
              ) : (
                <BarList
                  label="Entregas por repartidor"
                  rows={d.byDriver.map((x) => ({
                    key: x.name,
                    name: x.name,
                    value: x.deliveries,
                    valueLabel: plural(x.deliveries, 'entrega', 'entregas'),
                    detail: `En camino promedio: ${min(x.avgRoadMinutes)}`,
                  }))}
                />
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}

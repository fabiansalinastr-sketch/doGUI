import {
  type ConsolidatedReportDto,
  formatCents,
  localDateKey,
  PAY_METHOD_LABELS,
  PayMethod,
  presetRange,
  REPORT_PRESET_LABELS,
  ReportPreset,
} from '@dogui/shared';
import { type ReactNode, useState } from 'react';
import { BarList, ColumnChart, SegmentedBar, StatTile } from '@/components/charts';
import { ErrorText } from '@/components/ui';
import { formatAxisMoney } from '@/lib/chartScale';
import { useApiGet } from '@/hooks/useApi';
import { plural, shortDay } from './format';

/**
 * Ventas de TODOS los locales de la cuenta del dueño, juntas y por local. Restaurantes: cuentas
 * cobradas; tiendas: ventas no anuladas.
 */
export function ConsolidatedSection() {
  const [preset, setPreset] = useState<ReportPreset>(ReportPreset.SIETE_DIAS);
  const range = presetRange(preset, localDateKey(new Date()));
  const { data, error, loading } = useApiGet<ConsolidatedReportDto>(
    `/reports/consolidated?from=${range.from}&to=${range.to}`,
  );
  const names = new Map(data?.locales.map((l) => [l.id, l.name]));

  return (
    <section aria-labelledby="consolidado" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="consolidado" className="text-xl font-bold">
          Ventas de todos mis locales
        </h2>
        <div role="group" aria-label="Periodo" className="flex flex-wrap gap-2">
          {Object.values(ReportPreset).map((p) => (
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
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      {!data ? (
        !error && <p className="text-slate-400">Cargando…</p>
      ) : (
        <div
          className={`flex flex-col gap-3 transition-opacity ${loading ? 'opacity-60' : ''}`}
          aria-busy={loading}
        >
          <p className="text-sm text-slate-400">
            {data.days === 1
              ? shortDay(data.from)
              : `${shortDay(data.from)} – ${shortDay(data.to)}`}{' '}
            · {plural(data.locales.length, 'local', 'locales')}
          </p>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <StatTile label="Ventas" value={formatCents(data.totals.salesCents)} />
            <StatTile label="Pedidos y ventas" value={data.totals.orders.toLocaleString('es-EC')} />
            <StatTile label="Ticket promedio" value={formatCents(data.totals.avgTicketCents)} />
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <Card title="Por local" subtitle="Ventas del periodo">
              <BarList
                label="Ventas por local"
                ranked={false}
                rows={[...data.locales]
                  .sort((a, z) => z.salesCents - a.salesCents)
                  .map((l) => ({
                    key: l.id,
                    name: `${l.name}${l.suspended ? ' (suspendido)' : ''}`,
                    value: l.salesCents,
                    valueLabel: formatCents(l.salesCents),
                    detail: plural(
                      l.orders,
                      l.businessType === 'TIENDA' ? 'venta' : 'pedido',
                      l.businessType === 'TIENDA' ? 'ventas' : 'pedidos',
                    ),
                  }))}
              />
            </Card>
            <Card title="Formas de pago" subtitle="Todos los locales">
              {Object.values(data.byMethod).every((v) => v === 0) ? (
                <Empty />
              ) : (
                <SegmentedBar
                  label="Cobrado por forma de pago"
                  format={formatCents}
                  parts={Object.values(PayMethod).map((m) => ({
                    key: m,
                    name: PAY_METHOD_LABELS[m],
                    value: data.byMethod[m],
                  }))}
                />
              )}
            </Card>
            {data.days > 1 && (
              <Card title="Ventas por día" subtitle="Suma de todos los locales" wide>
                <ColumnChart
                  label="Ventas por día de todos los locales"
                  format={formatCents}
                  formatAxis={formatAxisMoney}
                  data={data.daily.map((d) => ({
                    key: d.date,
                    label: shortDay(d.date),
                    value: d.salesCents,
                    details: Object.entries(d.byLocal).map(
                      ([id, cents]) => `${names.get(id) ?? 'Local'}: ${formatCents(cents)}`,
                    ),
                  }))}
                />
              </Card>
            )}
          </div>

          <div className="overflow-x-auto rounded-2xl bg-slate-900">
            <table className="w-full min-w-[36rem] text-left">
              <caption className="sr-only">Detalle por local</caption>
              <thead className="text-sm text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Local</th>
                  <th className="px-4 py-3 text-right font-medium">Ventas</th>
                  <th className="px-4 py-3 text-right font-medium">Pedidos / ventas</th>
                  <th className="px-4 py-3 text-right font-medium">Ticket promedio</th>
                  {Object.values(PayMethod).map((m) => (
                    <th key={m} className="px-4 py-3 text-right font-medium">
                      {PAY_METHOD_LABELS[m]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 tabular-nums">
                {data.locales.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-3">
                      <span className="font-semibold">{l.name}</span>
                      <span className="block text-sm text-slate-400">
                        {l.businessType === 'TIENDA' ? 'Tienda' : 'Restaurante'}
                        {l.suspended && ' · suspendido'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">{formatCents(l.salesCents)}</td>
                    <td className="px-4 py-3 text-right">{l.orders.toLocaleString('es-EC')}</td>
                    <td className="px-4 py-3 text-right">{formatCents(l.avgTicketCents)}</td>
                    {Object.values(PayMethod).map((m) => (
                      <td key={m} className="px-4 py-3 text-right">
                        {formatCents(l.byMethod[m])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

function Card({
  title,
  subtitle,
  wide,
  children,
}: {
  title: string;
  subtitle?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={`flex min-w-0 flex-col gap-3 rounded-2xl bg-slate-900 p-4 ${wide ? 'lg:col-span-2' : ''}`}
    >
      <div>
        <h3 className="font-bold">{title}</h3>
        {subtitle && <p className="text-sm text-slate-400">{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}

function Empty() {
  return <p className="text-slate-400">Sin datos en este periodo.</p>;
}

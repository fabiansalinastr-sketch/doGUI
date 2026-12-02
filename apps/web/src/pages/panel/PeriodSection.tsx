import { FileSpreadsheet } from 'lucide-react';
import {
  formatCents,
  localDateKey,
  PAY_METHOD_LABELS,
  PayMethod,
  type PeriodReportDto,
  presetRange,
  REPORT_PRESET_LABELS,
  ReportPreset,
  SocketEvents,
  WEEKDAY_LABELS,
} from '@dogui/shared';
import { type ReactNode, useState } from 'react';
import { BarList, ColumnChart, Delta, SegmentedBar, StatTile } from '@/components/charts';
import { ErrorText } from '@/components/ui';
import { formatAxisMoney } from '@/lib/chartScale';
import { useApiGet } from '@/hooks/useApi';
import { useLiveReload } from '@/hooks/useLiveReload';
import { useAuth } from '@/auth/useAuth';
import { downloadText, periodReportToCsv } from '@/lib/reportCsv';
import { dayTime, minutes, plural, shortDay } from './format';

const PERIOD_EVENTS = [SocketEvents.BILL_PAID, SocketEvents.ORDER_UPDATED] as const;
const PRESET_KEY = 'dogui.panel.periodo';

function readPreset(): ReportPreset {
  try {
    const v = localStorage.getItem(PRESET_KEY);
    if (v && (Object.values(ReportPreset) as string[]).includes(v)) return v as ReportPreset;
  } catch {
    /* sin almacenamiento: se usa el valor por defecto */
  }
  return ReportPreset.SIETE_DIAS;
}

const ID_LABEL = { CEDULA: 'Cédula', RUC: 'RUC', TELEFONO: 'Teléfono', CONSUMIDOR_FINAL: '' };

export function PeriodSection() {
  const { me } = useAuth();
  const [preset, setPreset] = useState<ReportPreset>(readPreset);
  const today = localDateKey(new Date());
  const range = presetRange(preset, today);
  const { data, error, loading, reload } = useApiGet<PeriodReportDto>(
    `/reports/period?from=${range.from}&to=${range.to}`,
  );
  // Todos los periodos terminan hoy: un cobro nuevo cambia el reporte.
  useLiveReload(PERIOD_EVENTS, reload, 2000);

  function choose(p: ReportPreset) {
    setPreset(p);
    try {
      localStorage.setItem(PRESET_KEY, p);
    } catch {
      /* no importa si no se guarda */
    }
  }

  const prevLabel = preset === 'hoy' ? 'ayer' : `los ${data?.days ?? ''} días anteriores`;

  return (
    <section aria-labelledby="periodo" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="periodo" className="text-xl font-bold">
            Ventas del periodo
          </h2>
          {data && (
            <button
              type="button"
              className="btn-secondary min-h-touch px-3 text-base"
              onClick={() =>
                downloadText(
                  periodReportToCsv(data, me?.restaurant.name ?? 'doGui'),
                  `doGui-ventas-${data.from}-a-${data.to}.csv`,
                  'text/csv;charset=utf-8',
                )
              }
            >
              <FileSpreadsheet className="h-5 w-5" aria-hidden />
              Exportar a Excel
            </button>
          )}
        </div>
        <div role="group" aria-label="Periodo" className="flex flex-wrap gap-2">
          {Object.values(ReportPreset).map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={p === preset}
              onClick={() => choose(p)}
              className={`${p === preset ? 'btn-selected' : 'btn-secondary'} px-4 text-base`}
            >
              {REPORT_PRESET_LABELS[p]}
            </button>
          ))}
        </div>
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      {!data ? (
        <p className="text-slate-400">Cargando…</p>
      ) : (
        <div
          className={`flex flex-col gap-3 transition-opacity ${loading ? 'opacity-60' : ''}`}
          aria-busy={loading}
        >
          <p className="text-sm text-slate-400">
            {data.days === 1
              ? shortDay(data.from)
              : `${shortDay(data.from)} – ${shortDay(data.to)}`}
          </p>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile label="Ventas" value={formatCents(data.totals.salesCents)}>
              <Delta
                current={data.totals.salesCents}
                previous={data.previous.salesCents}
                vs={prevLabel}
              />
            </StatTile>
            <StatTile label="Pedidos" value={data.totals.orders.toLocaleString('es-EC')}>
              <Delta current={data.totals.orders} previous={data.previous.orders} vs={prevLabel} />
            </StatTile>
            <StatTile label="Ticket promedio" value={formatCents(data.totals.avgTicketCents)}>
              <p className="text-sm text-slate-400">
                {plural(data.totals.guests, 'comensal', 'comensales')}
              </p>
            </StatTile>
            <StatTile label="Descuentos" value={formatCents(data.totals.discountCents)}>
              <p className="text-sm text-slate-400">
                {plural(data.totals.cancelledItems, 'plato anulado', 'platos anulados')} (
                {formatCents(data.totals.cancelledCents)})
              </p>
            </StatTile>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {data.days > 1 && (
              <Card title="Ventas por día" wide>
                <ColumnChart
                  label="Ventas por día"
                  format={formatCents}
                  formatAxis={formatAxisMoney}
                  data={data.daily.map((d) => ({
                    key: d.date,
                    label: shortDay(d.date),
                    value: d.salesCents,
                    details: [plural(d.orders, 'pedido', 'pedidos')],
                  }))}
                />
              </Card>
            )}
            <Card title="Ventas por hora" subtitle="Hora del cobro, total del periodo">
              {data.byHour.length === 0 ? (
                <Empty />
              ) : (
                <ColumnChart
                  label="Ventas por hora"
                  format={formatCents}
                  formatAxis={formatAxisMoney}
                  data={data.byHour.map((h) => ({
                    key: String(h.hour),
                    label: `${h.hour}h`,
                    title: `${h.hour}:00 – ${h.hour}:59`,
                    value: h.salesCents,
                    details: [plural(h.orders, 'pedido', 'pedidos')],
                  }))}
                />
              )}
            </Card>
            {data.days >= 7 ? (
              <Card title="Por día de la semana" subtitle="Venta promedio de cada día">
                <ColumnChart
                  label="Venta promedio por día de la semana"
                  format={formatCents}
                  formatAxis={formatAxisMoney}
                  data={data.byWeekday.map((w) => ({
                    key: String(w.weekday),
                    label: WEEKDAY_LABELS[w.weekday - 1]!,
                    value: w.avgSalesCents,
                    details: [
                      `Total: ${formatCents(w.salesCents)}`,
                      `${plural(w.occurrences, 'día', 'días')} en el periodo`,
                    ],
                  }))}
                />
              </Card>
            ) : (
              <Card title="Formas de pago">
                <PayMethods data={data} />
              </Card>
            )}
            <Card title="Platos más vendidos" subtitle="Unidades de pedidos cobrados">
              {data.topDishes.length === 0 ? (
                <Empty />
              ) : (
                <BarList
                  label="Platos más vendidos"
                  rows={data.topDishes.map((d) => ({
                    key: d.dishId,
                    name: d.name,
                    value: d.quantity,
                    valueLabel: `${d.quantity.toLocaleString('es-EC')} u`,
                    detail: formatCents(d.salesCents),
                  }))}
                />
              )}
            </Card>
            {data.days >= 7 && (
              <Card title="Formas de pago">
                <PayMethods data={data} />
              </Card>
            )}
            <Card
              title="Tiempo de preparación"
              subtitle="Promedio desde que llega a cocina hasta «listo»"
            >
              {data.stations.every((s) => s.items === 0) ? (
                <Empty />
              ) : (
                <BarList
                  label="Tiempo de preparación por estación"
                  ranked={false}
                  rows={data.stations.map((s) => ({
                    key: s.stationId,
                    name: s.name,
                    value: s.avgPrepMinutes ?? 0,
                    valueLabel: minutes(s.avgPrepMinutes),
                    detail: plural(s.items, 'plato', 'platos'),
                  }))}
                />
              )}
            </Card>
            <Card
              title="Clientes recurrentes"
              subtitle={`${plural(data.customers.recurring, 'cliente vino', 'clientes vinieron')} 2 veces o más, de ${data.customers.identified} identificados`}
            >
              {data.customers.top.length === 0 ? (
                <Empty text="Nadie repitió en este periodo." />
              ) : (
                <ul className="divide-y divide-slate-800">
                  {data.customers.top.map((c) => (
                    <li key={c.customerId} className="flex items-center gap-3 py-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{c.name}</p>
                        <p className="text-sm text-slate-400">
                          {ID_LABEL[c.idType]} {c.identifier} · última: {dayTime(c.lastVisitAt)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold tabular-nums">
                          {plural(c.visits, 'visita', 'visitas')}
                        </p>
                        <p className="text-sm tabular-nums text-slate-400">
                          {formatCents(c.salesCents)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <Card
              title="Platos anulados"
              subtitle={`${plural(data.totals.cancelledItems, 'plato', 'platos')} · ${formatCents(data.totals.cancelledCents)}`}
            >
              {data.cancellations.length === 0 ? (
                <Empty text="Sin anulaciones." />
              ) : (
                <Expandable
                  items={data.cancellations}
                  render={(c) => (
                    <li key={c.itemId} className="flex flex-col gap-0.5 py-2">
                      <div className="flex items-baseline gap-2">
                        <p className="min-w-0 flex-1 truncate font-medium">
                          {c.quantity}× {c.dishName}
                        </p>
                        <p className="tabular-nums">{formatCents(c.amountCents)}</p>
                      </div>
                      <p className="text-sm text-slate-400">
                        {c.tableName}
                        {c.guestName ? ` (${c.guestName})` : ''} · #{c.orderNumber} ·{' '}
                        {dayTime(c.at)} · {c.byName}
                        {c.started && ' · ya estaba en preparación'}
                      </p>
                      <p className="text-sm text-slate-300">«{c.reason}»</p>
                    </li>
                  )}
                />
              )}
            </Card>
            <Card
              title="Descuentos"
              subtitle={`${formatCents(data.totals.discountCents)} en cuentas cobradas`}
            >
              {data.discounts.length === 0 ? (
                <Empty text="Sin descuentos." />
              ) : (
                <Expandable
                  items={data.discounts}
                  render={(d) => (
                    <li key={d.billId} className="flex flex-col gap-0.5 py-2">
                      <div className="flex items-baseline gap-2">
                        <p className="min-w-0 flex-1 truncate font-medium">
                          {d.tableName}
                          {d.guestName ? ` (${d.guestName})` : ''} · #{d.orderNumber}
                          {d.type === 'PORCENTAJE' && (
                            <span className="text-slate-400"> ({d.value / 100} %)</span>
                          )}
                        </p>
                        <p className="tabular-nums">−{formatCents(d.discountCents)}</p>
                      </div>
                      <p className="text-sm text-slate-400">
                        {dayTime(d.at)} · {d.byName}
                        {!d.paid && ' · cuenta sin cobrar'}
                      </p>
                      <p className="text-sm text-slate-300">«{d.reason}»</p>
                    </li>
                  )}
                />
              )}
            </Card>
          </div>
        </div>
      )}
    </section>
  );
}

function PayMethods({ data }: { data: PeriodReportDto }) {
  const total = Object.values(data.byMethod).reduce((s, v) => s + v, 0);
  if (total === 0) return <Empty />;
  return (
    <SegmentedBar
      label="Cobrado por forma de pago"
      format={formatCents}
      parts={Object.values(PayMethod).map((m) => ({
        key: m,
        name: PAY_METHOD_LABELS[m],
        value: data.byMethod[m],
      }))}
    />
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

function Empty({ text = 'Sin datos en este periodo.' }: { text?: string }) {
  return <p className="text-slate-400">{text}</p>;
}

/** Lista que muestra las primeras filas y el resto al pedirlo. */
function Expandable<T>({
  items,
  render,
  initial = 6,
}: {
  items: T[];
  render(item: T): ReactNode;
  initial?: number;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, initial);
  return (
    <>
      <ul className="divide-y divide-slate-800">{shown.map(render)}</ul>
      {items.length > initial && (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          className="btn-secondary self-start px-4 text-base"
        >
          {all ? 'Ver menos' : `Ver todos (${items.length})`}
        </button>
      )}
    </>
  );
}

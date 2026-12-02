import { ArrowLeft, Check, Printer, TriangleAlert } from 'lucide-react';
import {
  plural,
  type BillDto,
  type BillingOverviewDto,
  type BillTotals,
  calculateBill,
  formatCents,
  type PayBillResponse,
  formatRate,
  PAY_METHOD_LABELS,
  SocketEvents,
  type SplitMode,
} from '@dogui/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { AppShell } from '@/components/AppShell';
import { ErrorText } from '@/components/ui';
import { errorMessage, useAction } from '@/hooks/useApi';
import { useLiveReload } from '@/hooks/useLiveReload';
import { apiFetch } from '@/lib/api';
import { DiscountModal } from './DiscountModal';
import { PaymentModal } from './PaymentModal';
import { ic } from '@/lib/icon';

const LIVE = [SocketEvents.ORDER_UPDATED, SocketEvents.CASH_UPDATED] as const;

/** Desglose de totales (subtotal, descuento, base, IVA, servicio, total). */
export function TotalsTable({ t, big }: { t: BillTotals; big?: boolean }) {
  const row = (label: string, v: number, cls = '') => (
    <div className={`flex justify-between ${cls}`}>
      <span>{label}</span>
      <span className="tabular-nums">{formatCents(v)}</span>
    </div>
  );
  return (
    <div className="flex flex-col gap-0.5 text-slate-300">
      {row('Subtotal', t.grossCents)}
      {t.discountCents > 0 && row('Descuento', -t.discountCents, 'text-amber-300')}
      {t.byRate.length > 1
        ? t.byRate.map((g) => (
            <div key={g.ivaRateBp}>{row(`Base IVA ${formatRate(g.ivaRateBp)}`, g.baseCents)}</div>
          ))
        : row('Base sin IVA', t.baseCents)}
      {row('IVA', t.ivaCents)}
      {t.serviceCents > 0 && row('Servicio', t.serviceCents)}
      {row(
        'Total',
        t.totalCents,
        `mt-1 font-extrabold text-slate-50 ${big ? 'text-3xl' : 'text-xl'}`,
      )}
    </div>
  );
}

export function BillPage() {
  const { orderId = '' } = useParams();
  const { me } = useAuth();
  const [data, setData] = useState<BillingOverviewDto | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const action = useAction();

  const [mode, setMode] = useState<SplitMode>('NINGUNA');
  const [parts, setParts] = useState(2);
  const [assign, setAssign] = useState<Record<string, number>>({});
  const [paying, setPaying] = useState<BillDto | null>(null);
  const [discounting, setDiscounting] = useState<BillDto | null>(null);

  const reload = useCallback(async () => {
    try {
      setData(await apiFetch<BillingOverviewDto>(`/orders/${orderId}/billing`));
      setLoadError(null);
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }, [orderId]);

  useEffect(() => {
    void reload();
  }, [reload]);
  useLiveReload(LIVE, reload);

  // Vista previa de la división por ítems (misma lógica que el servidor).
  // El servicio lo decide el servidor por pedido (para llevar puede ir sin servicio).
  const settings = me &&
    data && {
      ivaRateBp: me.restaurant.ivaRateBp,
      pricesIncludeIva: me.restaurant.pricesIncludeIva,
      serviceEnabled: data.serviceRateBp > 0,
      serviceRateBp: data.serviceRateBp,
    };
  const itemParts = useMemo(() => {
    if (!data || !settings) return [];
    return Array.from({ length: parts }, (_, p) => {
      const items = data.items.filter((i) => (assign[i.id] ?? 0) === p);
      return { items, totals: calculateBill(items, settings) };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, assign, parts, me]);

  async function generate() {
    const body =
      mode === 'NINGUNA'
        ? { mode }
        : mode === 'IGUALES'
          ? { mode, parts }
          : { mode, groups: itemParts.map((p) => p.items.map((i) => i.id)) };
    const r = await action.run(() =>
      apiFetch<BillingOverviewDto>(`/orders/${orderId}/bills`, { method: 'POST', body }),
    );
    if (r) setData(r);
  }

  async function resetSplit() {
    const r = await action.run(() =>
      apiFetch<BillingOverviewDto>(`/orders/${orderId}/bills/reset`, { method: 'POST' }),
    );
    if (r) setData(r);
  }

  if (!data) {
    return (
      <AppShell title="Cuenta">
        <div className="p-4">
          <ErrorText>{loadError}</ErrorText>
          {!loadError && <p className="text-slate-400">Cargando cuenta…</p>}
        </div>
      </AppShell>
    );
  }

  const closed = data.orderStatus === 'CERRADO';
  const anyPaid = data.bills.some((b) => b.status === 'PAGADA');
  const notDelivered = data.items.filter((i) => i.notDelivered).length;
  const emptyPart = mode === 'ITEMS' && itemParts.some((p) => p.items.length === 0);

  return (
    <AppShell
      title={`${data.tableName}${data.guestName ? ` · ${data.guestName}` : ''} · cuenta #${data.orderNumber}`}
    >
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-4">
        <Link to="/caja" className="btn-secondary self-start text-base">
          <ArrowLeft className={ic} aria-hidden /> Caja
        </Link>
        <ErrorText>{action.error ?? loadError}</ErrorText>

        {closed && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-emerald-950/60 p-5 ring-2 ring-emerald-500">
            <p className="flex-1 text-2xl font-extrabold text-emerald-300">
              <Check className={ic} aria-hidden /> Cuenta cobrada · {data.tableName} quedó libre
            </p>
            <Link to="/caja" className="btn-primary">
              Volver a caja
            </Link>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_1.2fr]">
          {/* Consumo */}
          <section className="flex flex-col gap-3 rounded-2xl bg-slate-900 p-4">
            <h2 className="text-lg font-extrabold">
              Consumo · mesero {data.waiterName.split(' ')[0]}
            </h2>
            {notDelivered > 0 && !closed && (
              <p className="rounded-xl bg-amber-500/15 p-2 font-semibold text-amber-200">
                <TriangleAlert className={ic} aria-hidden />{' '}
                {notDelivered === 1
                  ? '1 plato aún no entregado.'
                  : `${notDelivered} platos aún no entregados.`}{' '}
                Puedes cobrar igual.
              </p>
            )}
            <ul className="flex flex-col divide-y divide-slate-800">
              {data.items.map((i) => (
                <li key={i.id} className="flex items-center gap-3 py-2">
                  <span className="w-8 text-center text-lg font-extrabold">{i.quantity}×</span>
                  <span className="flex-1">
                    {i.dishName}
                    {i.options && <span className="block text-sm text-slate-400">{i.options}</span>}
                    {i.notDelivered && (
                      <span className="ml-2 text-sm text-amber-300">en cocina</span>
                    )}
                  </span>
                  <span className="tabular-nums">{formatCents(i.unitPriceCents * i.quantity)}</span>
                  {mode === 'ITEMS' && data.bills.length === 0 && (
                    <div className="flex gap-1">
                      {Array.from({ length: parts }, (_, p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setAssign({ ...assign, [i.id]: p })}
                          aria-label={`Parte ${p + 1}`}
                          className={`h-11 w-11 rounded-lg font-extrabold ${(assign[i.id] ?? 0) === p ? 'bg-slate-100 text-slate-950' : 'bg-slate-700'}`}
                        >
                          {p + 1}
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <TotalsTable t={data.totals} />
          </section>

          {/* Cuentas */}
          <section className="flex flex-col gap-3">
            {data.bills.length === 0 && !closed && (
              <div className="flex flex-col gap-3 rounded-2xl bg-slate-900 p-4">
                <h2 className="text-lg font-extrabold">¿Cómo se cobra?</h2>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['NINGUNA', 'Una cuenta'],
                      ['IGUALES', 'Partes iguales'],
                      ['ITEMS', 'Por platos'],
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMode(m)}
                      className={mode === m ? 'btn-selected' : 'btn-secondary'}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {mode !== 'NINGUNA' && (
                  <div className="flex items-center gap-3">
                    <span className="font-semibold">Partes:</span>
                    <button
                      type="button"
                      className="btn-secondary w-14"
                      onClick={() => setParts(Math.max(2, parts - 1))}
                    >
                      −
                    </button>
                    <span className="w-8 text-center text-2xl font-extrabold">{parts}</span>
                    <button
                      type="button"
                      className="btn-secondary w-14"
                      onClick={() => setParts(Math.min(10, parts + 1))}
                    >
                      +
                    </button>
                  </div>
                )}
                {mode === 'IGUALES' && (
                  <p className="text-slate-300">
                    Cada persona paga {formatCents(Math.floor(data.totals.totalCents / parts))}
                    {data.totals.totalCents % parts ? ' (las primeras, 1 centavo más)' : ''}.
                  </p>
                )}
                {mode === 'ITEMS' && (
                  <div className="grid grid-cols-2 gap-2">
                    {itemParts.map((p, idx) => (
                      <div
                        key={idx}
                        className={`rounded-xl p-2 ${p.items.length ? 'bg-slate-800' : 'bg-red-950/50'}`}
                      >
                        <p className="font-extrabold">Parte {idx + 1}</p>
                        <p className="text-sm text-slate-400">
                          {p.items.length
                            ? plural(p.items.length, 'plato', 'platos')
                            : 'Sin platos: asígnale alguno'}
                        </p>
                        <p className="text-lg font-extrabold">{formatCents(p.totals.totalCents)}</p>
                      </div>
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  className="btn-primary h-14 text-xl"
                  onClick={generate}
                  disabled={action.busy || emptyPart}
                >
                  {mode === 'NINGUNA'
                    ? `Cobrar ${formatCents(data.totals.totalCents)}`
                    : 'Dividir la cuenta'}
                </button>
              </div>
            )}

            {data.bills.map((b) => (
              <article
                key={b.id}
                className={`flex flex-col gap-3 rounded-2xl p-4 ${b.status === 'PAGADA' ? 'bg-emerald-950/40 ring-1 ring-emerald-700' : 'bg-slate-900 ring-2 ring-brand-600'}`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-xl font-extrabold">
                    {b.partsCount > 1 ? `Parte ${b.partNumber} de ${b.partsCount}` : 'Cuenta'}
                  </h3>
                  {b.status === 'PAGADA' && (
                    <span className="font-extrabold text-emerald-300">
                      <Check className={ic} aria-hidden /> Cobrada
                    </span>
                  )}
                </div>
                {b.splitMode === 'ITEMS' && (
                  <p className="text-slate-300">
                    {b.items.map((i) => `${i.quantity}× ${i.dishName}`).join(', ')}
                  </p>
                )}
                <TotalsTable t={b} />
                {b.discountReason && (
                  <p className="text-sm text-amber-300">
                    Descuento: {b.discountReason}
                    {b.discountByName ? ` (${b.discountByName.split(' ')[0]})` : ''}
                  </p>
                )}
                {b.status === 'PAGADA' ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="flex-1 text-sm text-slate-300">
                      {b.payments
                        .map((p) => `${PAY_METHOD_LABELS[p.method]} ${formatCents(p.amountCents)}`)
                        .join(' + ')}
                      {b.invoiceNumber ? ` · Comprobante ${b.invoiceNumber}` : ''}
                    </p>
                    {b.invoiceId && (
                      <a
                        href={`/comprobante/${b.invoiceId}?imprimir=1`}
                        target="_blank"
                        rel="noreferrer"
                        className="btn-secondary text-base"
                      >
                        <Printer className={ic} aria-hidden /> Imprimir
                      </a>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => setDiscounting(b)}
                    >
                      {b.discountCents > 0 ? 'Cambiar descuento' : 'Descuento'}
                    </button>
                    <button
                      type="button"
                      className="btn-primary h-14 text-xl"
                      onClick={() => setPaying(b)}
                    >
                      Cobrar {formatCents(b.totalCents)}
                    </button>
                  </div>
                )}
              </article>
            ))}

            {data.bills.length > 0 && !anyPaid && !closed && (
              <button
                type="button"
                className="btn text-base text-slate-400"
                onClick={resetSplit}
                disabled={action.busy}
              >
                Deshacer y cobrar de otra forma
              </button>
            )}
          </section>
        </div>
      </div>

      {paying && (
        <PaymentModal
          totalCents={paying.totalCents}
          title={`Cobrar ${paying.partsCount > 1 ? `parte ${paying.partNumber} de ${paying.partsCount} · ` : ''}${formatCents(paying.totalCents)}`}
          submit={async (body) => {
            const r = await apiFetch<PayBillResponse>(`/bills/${paying.id}/pay`, {
              method: 'POST',
              body,
            });
            return {
              changeCents: r.changeCents,
              number: r.invoiceNumber,
              printPath: `/comprobante/${r.invoiceId}`,
              note: r.orderClosed ? 'La mesa quedó libre.' : null,
            };
          }}
          limitCents={data.consumidorFinalLimitCents}
          onClose={() => setPaying(null)}
          onPaid={() => void reload()}
        />
      )}
      {discounting && (
        <DiscountModal
          bill={discounting}
          onClose={() => setDiscounting(null)}
          onSaved={() => {
            setDiscounting(null);
            void reload();
          }}
        />
      )}
    </AppShell>
  );
}

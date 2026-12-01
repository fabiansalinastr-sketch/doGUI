import {
  type CommissionReportDto,
  formatCents,
  localDateKey,
  PLAN_LABELS,
  type SellerCommissionDto,
  TIMEZONE,
} from '@dogui/shared';
import { Banknote, ChevronDown } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { ErrorText, TextInput } from '@/components/ui';
import { errorMessage, useAction } from '@/hooks/useApi';
import { platformFetch } from './platformApi';

const dayFmt = new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeZone: TIMEZONE });
const monthFmt = new Intl.DateTimeFormat('es-EC', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const monthName = (m: string) => monthFmt.format(new Date(`${m}-15T12:00:00Z`));

/**
 * Comisiones del mes por vendedor: ventas nuevas ($10, anual $30) y renovaciones ($2 por mes hasta
 * el mes 12), lo ya pagado y lo pendiente. «Marcar como pagado» registra que se le transfirió.
 */
export function CommissionsSection({ refreshKey }: { refreshKey: number }) {
  const [month, setMonth] = useState(() => localDateKey(new Date(), TIMEZONE).slice(0, 7));
  const [data, setData] = useState<CommissionReportDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await platformFetch<CommissionReportDto>(`/comisiones?mes=${month}`));
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [month]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  return (
    <section className="flex flex-col gap-3" aria-labelledby="commissions-title">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="commissions-title" className="mr-auto text-xl font-bold">
          Comisiones
        </h2>
        <label className="flex items-center gap-2 text-sm text-slate-400">
          Mes
          <TextInput
            type="month"
            value={month}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
            className="w-auto"
          />
        </label>
      </div>
      <p className="text-sm text-slate-400">
        Por los pagos de clientes registrados en {monthName(month)}: $10 por venta nueva ($30 si es
        anual) y $2 por cada mes renovado hasta el mes 12. Se pagan los primeros 5 días del mes
        siguiente.
      </p>
      <ErrorText>{error}</ErrorText>
      {data && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-slate-900 p-4">
              <p className="text-sm text-slate-400">Comisiones del mes</p>
              <p className="text-2xl font-bold tabular-nums">{formatCents(data.totalCents)}</p>
            </div>
            <div className="rounded-2xl bg-slate-900 p-4">
              <p className="text-sm text-slate-400">Por pagar</p>
              <p
                className={`text-2xl font-bold tabular-nums ${
                  data.pendingCents > 0 ? 'text-amber-300' : ''
                }`}
              >
                {formatCents(data.pendingCents)}
              </p>
            </div>
          </div>
          {data.sellers.length === 0 ? (
            <p className="rounded-2xl bg-slate-900 p-5 text-slate-400">
              Ningún vendedor generó comisiones en {monthName(month)}.
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {data.sellers.map((s) => (
                <SellerCommissionCard key={s.seller.id} s={s} month={month} onPaid={setData} />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function SellerCommissionCard({
  s,
  month,
  onPaid,
}: {
  s: SellerCommissionDto;
  month: string;
  onPaid(r: CommissionReportDto): void;
}) {
  const [open, setOpen] = useState(false);
  const [reference, setReference] = useState('');
  const action = useAction();

  async function pay() {
    if (
      !window.confirm(
        `¿Registrar que le pagaste ${formatCents(s.pendingCents)} a ${s.seller.name} por ${monthName(month)}?`,
      )
    ) {
      return;
    }
    const res = await action.run(() =>
      platformFetch<CommissionReportDto>('/comisiones/pagar', {
        method: 'POST',
        body: { sellerId: s.seller.id, month, reference: reference.trim() || undefined },
      }),
    );
    if (res) {
      setReference('');
      onPaid(res);
    }
  }

  return (
    <li className="flex flex-col gap-3 rounded-2xl bg-slate-900 p-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-[10rem] flex-1">
          <p className="text-lg font-bold">
            {s.seller.name} <span className="font-mono text-slate-400">{s.seller.code}</span>
          </p>
          <p className="text-sm text-slate-400">
            {s.sales} {s.sales === 1 ? 'venta' : 'ventas'} · {s.renewals}{' '}
            {s.renewals === 1 ? 'renovación' : 'renovaciones'}
            {s.seller.idNumber && ` · C.I./RUC ${s.seller.idNumber}`}
          </p>
        </div>
        <dl className="grid grid-cols-3 gap-x-4 text-right text-sm">
          <dt className="text-slate-400">Total</dt>
          <dt className="text-slate-400">Pagado</dt>
          <dt className="text-slate-400">Pendiente</dt>
          <dd className="text-lg font-bold tabular-nums">{formatCents(s.totalCents)}</dd>
          <dd className="text-lg font-bold tabular-nums">{formatCents(s.paidCents)}</dd>
          <dd
            className={`text-lg font-bold tabular-nums ${
              s.pendingCents > 0 ? 'text-amber-300' : 'text-[var(--viz-good)]'
            }`}
          >
            {formatCents(s.pendingCents)}
          </dd>
        </dl>
      </div>

      {s.pendingCents > 0 && (
        <div className="flex flex-wrap gap-2">
          <TextInput
            aria-label={`Comprobante del pago a ${s.seller.name}`}
            placeholder="Nº de transferencia (opcional)"
            value={reference}
            maxLength={80}
            onChange={(e) => setReference(e.target.value)}
            className="w-auto flex-1"
          />
          <button
            type="button"
            className="btn-primary"
            disabled={action.busy}
            onClick={() => void pay()}
          >
            <Banknote className="h-5 w-5" aria-hidden />
            Marcar {formatCents(s.pendingCents)} como pagado
          </button>
        </div>
      )}
      <ErrorText>{action.error}</ErrorText>

      <button
        type="button"
        className="flex items-center gap-1 self-start text-sm font-semibold text-brand-400"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} />
        {open ? 'Ocultar detalle' : 'Ver detalle'}
      </button>
      {open && (
        <ul className="flex flex-col divide-y divide-slate-800 text-sm">
          {s.lines.map((l) => (
            <li key={l.paymentId} className="flex flex-wrap justify-between gap-x-3 py-2">
              <span>
                <b>{l.business}</b> · {l.kind === 'VENTA' ? 'Venta' : 'Renovación'} ·{' '}
                {PLAN_LABELS[l.plan]} ({formatCents(l.baseCents)})
              </span>
              <span className="tabular-nums">
                <span className="text-slate-400">{dayFmt.format(new Date(l.paidAt))} · </span>
                <b>{formatCents(l.commissionCents)}</b>
              </span>
            </li>
          ))}
          {s.payouts.map((p) => (
            <li
              key={p.id}
              className="flex flex-wrap justify-between gap-x-3 py-2 text-[var(--viz-good)]"
            >
              <span>Pagado{p.reference && ` · ${p.reference}`}</span>
              <span className="tabular-nums">
                {dayFmt.format(new Date(p.createdAt))} · <b>−{formatCents(p.amountCents)}</b>
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

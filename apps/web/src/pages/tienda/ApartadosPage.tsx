import { Ban, Banknote, MessageCircle, PackagePlus, ReceiptText } from 'lucide-react';
import {
  formatCents,
  LAYAWAY_STATUS_LABELS,
  type LayawayDto,
  PAY_METHOD_LABELS,
  PayMethod,
  whatsappNumber,
} from '@dogui/shared';
import { type FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { ErrorText, Field, Modal, Select, TextInput, Toggle } from '@/components/ui';
import { useAction, useApiGet } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';
import { ic } from '@/lib/icon';
import { uuid } from '@/lib/uuid';
import { DepositFields } from '@/components/DepositFields';
import { depositPayments, EMPTY_DEPOSIT } from '@/lib/deposit';
import { PaymentModal } from '../caja/PaymentModal';

const day = (key: string) =>
  new Date(`${key}T12:00:00Z`).toLocaleDateString('es-EC', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

/** Apartados: prendas separadas con abono, saldo, abonar, liquidar o cancelar. */
export function ApartadosPage() {
  const { me } = useAuth();
  const owner = me?.user.role === 'DUENO';
  const [all, setAll] = useState(false);
  const list = useApiGet<LayawayDto[]>(`/layaways${all ? '?todos=1' : ''}`);
  const [paying, setPaying] = useState<LayawayDto | null>(null);
  const [completing, setCompleting] = useState<{ l: LayawayDto; clientId: string } | null>(null);
  const [cancelling, setCancelling] = useState<LayawayDto | null>(null);
  const rows = list.data ?? [];

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="mr-auto text-2xl font-bold">Apartados</h2>
        <button type="button" className="btn-secondary text-base" onClick={() => setAll((x) => !x)}>
          {all ? 'Ver solo los activos' : 'Ver todos'}
        </button>
        <Link to="/tienda/vender?apartado=1" className="btn-primary text-base">
          <PackagePlus className={ic} aria-hidden /> Nuevo apartado
        </Link>
      </div>
      <ErrorText>{list.error}</ErrorText>
      {list.data && rows.length === 0 && (
        <p className="rounded-2xl bg-slate-900 p-6 text-center text-slate-400">
          {all
            ? 'Aún no hay apartados.'
            : 'No hay apartados activos. Para separar una prenda con un abono, toca «Nuevo apartado».'}
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {rows.map((l) => {
          const wa = l.phone ? whatsappNumber(l.phone) : null;
          return (
            <li
              key={l.id}
              className={`flex flex-col gap-3 rounded-2xl bg-slate-900 p-4 ring-1 ${l.overdue ? 'ring-amber-600' : 'ring-slate-800'}`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xl font-extrabold">#{l.number}</span>
                <span className="font-semibold">{l.customerName}</span>
                {l.phone && <span className="text-slate-400">{l.phone}</span>}
                {l.status !== 'ACTIVO' && (
                  <span className="rounded-full bg-slate-700 px-2.5 py-0.5 text-sm font-bold">
                    {LAYAWAY_STATUS_LABELS[l.status]}
                  </span>
                )}
                {l.dueDate && l.status === 'ACTIVO' && (
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-sm font-bold ${l.overdue ? 'bg-amber-500 text-slate-950' : 'bg-slate-700'}`}
                  >
                    {l.overdue ? 'Venció el' : 'Retira hasta el'} {day(l.dueDate)}
                  </span>
                )}
              </div>
              <ul className="rounded-xl bg-slate-950/60 px-3 py-2 text-slate-300">
                {l.items.map((i, k) => (
                  <li key={k} className="flex justify-between gap-3">
                    <span>
                      {i.quantity} × {i.productName}{' '}
                      <span className="text-slate-500">{i.variantLabel}</span>
                    </span>
                    <span className="tabular-nums">
                      {formatCents(i.unitPriceCents * i.quantity)}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-slate-950/60 p-2">
                  <p className="text-sm text-slate-400">Total</p>
                  <p className="font-bold tabular-nums">{formatCents(l.totalCents)}</p>
                </div>
                <div className="rounded-xl bg-slate-950/60 p-2">
                  <p className="text-sm text-slate-400">Abonado</p>
                  <p className="font-bold tabular-nums text-emerald-300">
                    {formatCents(l.paidCents)}
                  </p>
                </div>
                <div className="rounded-xl bg-slate-950/60 p-2">
                  <p className="text-sm text-slate-400">Saldo</p>
                  <p className="font-bold tabular-nums text-amber-200">
                    {formatCents(l.balanceCents)}
                  </p>
                </div>
              </div>
              {l.payments.length > 0 && (
                <details className="text-sm text-slate-400">
                  <summary className="cursor-pointer">
                    {l.payments.length} abono{l.payments.length === 1 ? '' : 's'}
                  </summary>
                  <ul className="mt-1 pl-4">
                    {l.payments.map((p, k) => (
                      <li key={k}>
                        {new Date(p.createdAt).toLocaleDateString('es-EC')} ·{' '}
                        {formatCents(p.amountCents)} en {PAY_METHOD_LABELS[p.method].toLowerCase()}{' '}
                        · {p.byName}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {l.cancelReason && (
                <p className="text-red-300">
                  Cancelado: {l.cancelReason}
                  {l.refundCents > 0 && ` · devuelto ${formatCents(l.refundCents)}`}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {l.status === 'ACTIVO' && (
                  <>
                    <button
                      type="button"
                      className="btn-secondary text-base"
                      onClick={() => setCompleting({ l, clientId: uuid() })}
                    >
                      <ReceiptText className={ic} aria-hidden /> Liquidar{' '}
                      {formatCents(l.balanceCents)}
                    </button>
                    <button
                      type="button"
                      className="btn-secondary text-base"
                      onClick={() => setPaying(l)}
                    >
                      <Banknote className={ic} aria-hidden /> Abonar
                    </button>
                  </>
                )}
                {l.saleId && (
                  <Link to={`/tienda/venta/${l.saleId}`} className="btn-secondary text-base">
                    <ReceiptText className={ic} aria-hidden /> Comprobante {l.saleNumber}
                  </Link>
                )}
                {wa && (
                  <a
                    href={`https://wa.me/${wa}?text=${encodeURIComponent(`Hola ${l.customerName}, te escribimos por tu apartado #${l.number}. Saldo: ${formatCents(l.balanceCents)}.`)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-secondary text-base"
                  >
                    <MessageCircle className={ic} aria-hidden /> WhatsApp
                  </a>
                )}
                {owner && l.status === 'ACTIVO' && (
                  <button
                    type="button"
                    className="btn ml-auto px-3 text-base text-red-300 hover:bg-red-950"
                    onClick={() => setCancelling(l)}
                  >
                    <Ban className={ic} aria-hidden /> Cancelar
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {paying && (
        <DepositModal
          layaway={paying}
          onClose={() => setPaying(null)}
          onDone={async () => {
            setPaying(null);
            await list.reload();
          }}
        />
      )}
      {completing && me && (
        <PaymentModal
          totalCents={completing.l.balanceCents}
          title={`Liquidar apartado #${completing.l.number}`}
          limitCents={me.restaurant.consumidorFinalLimitCents}
          submit={async (body) => {
            const r = await apiFetch<{ sale: { id: string; number: string }; changeCents: number }>(
              `/layaways/${completing.l.id}/complete`,
              { method: 'POST', body: { clientId: completing.clientId, ...body } },
            );
            return {
              changeCents: r.changeCents,
              number: r.sale.number,
              printPath: `/tienda/venta/${r.sale.id}`,
            };
          }}
          onClose={() => setCompleting(null)}
          onPaid={() => {
            setCompleting(null);
            void list.reload();
          }}
        />
      )}
      {cancelling && (
        <CancelModal
          layaway={cancelling}
          onClose={() => setCancelling(null)}
          onDone={async () => {
            setCancelling(null);
            await list.reload();
          }}
        />
      )}
    </>
  );
}

function DepositModal({
  layaway,
  onClose,
  onDone,
}: {
  layaway: LayawayDto;
  onClose(): void;
  onDone(): Promise<void>;
}) {
  const action = useAction();
  const [v, setV] = useState(EMPTY_DEPOSIT);
  const [problem, setProblem] = useState<string | null>(null);
  const [change, setChange] = useState<number | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const d = depositPayments(v);
    if ('error' in d) return setProblem(d.error);
    if (d.payments.length === 0) return setProblem('Escribe cuánto abona.');
    setProblem(null);
    const r = await action.run(() =>
      apiFetch<{ changeCents: number }>(`/layaways/${layaway.id}/payments`, {
        method: 'POST',
        body: { payments: d.payments },
      }),
    );
    if (!r) return;
    if (r.changeCents > 0) setChange(r.changeCents);
    else await onDone();
  }

  return (
    <Modal open title={`Abonar al apartado #${layaway.number}`} onClose={onClose}>
      {change !== null ? (
        <div className="flex flex-col gap-4 text-center">
          <p className="text-lg">Vuelto</p>
          <p className="text-4xl font-extrabold">{formatCents(change)}</p>
          <button type="button" className="btn-primary" onClick={() => void onDone()}>
            Listo
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <p className="text-slate-300">
            Saldo: <strong>{formatCents(layaway.balanceCents)}</strong>. Para pagarlo todo usa
            «Liquidar» (emite el comprobante).
          </p>
          <DepositFields value={v} onChange={setV} />
          <ErrorText>{problem ?? action.error}</ErrorText>
          <button type="submit" className="btn-primary" disabled={action.busy}>
            Registrar abono
          </button>
        </form>
      )}
    </Modal>
  );
}

function CancelModal({
  layaway,
  onClose,
  onDone,
}: {
  layaway: LayawayDto;
  onClose(): void;
  onDone(): Promise<void>;
}) {
  const action = useAction();
  const [reason, setReason] = useState('');
  const [refund, setRefund] = useState(false);
  const [method, setMethod] = useState<PayMethod>('EFECTIVO');

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await action.run(() =>
      apiFetch(`/layaways/${layaway.id}/cancel`, {
        method: 'POST',
        body: { reason, refund, refundMethod: refund ? method : null },
      }),
    );
    if (r) await onDone();
  }

  return (
    <Modal open title={`Cancelar apartado #${layaway.number}`} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-slate-300">Las prendas vuelven al stock.</p>
        <Field label="Motivo" hint="Ej.: no volvió a tiempo, pidió su dinero.">
          {(id) => (
            <TextInput
              id={id}
              required
              minLength={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
        {layaway.paidCents > 0 && (
          <div className="flex flex-col gap-2">
            <span className="font-semibold">
              ¿Devolver lo abonado ({formatCents(layaway.paidCents)})?
            </span>
            <Toggle
              checked={refund}
              onChange={setRefund}
              label="Devolver lo abonado"
              onLabel="Sí, sale de la caja"
              offLabel="No se devuelve"
            />
            {refund && (
              <Select
                value={method}
                onChange={(e) => setMethod(e.target.value as PayMethod)}
                aria-label="Cómo se devuelve"
              >
                {Object.values(PayMethod).map((m) => (
                  <option key={m} value={m}>
                    {PAY_METHOD_LABELS[m]}
                  </option>
                ))}
              </Select>
            )}
          </div>
        )}
        <ErrorText>{action.error}</ErrorText>
        <button type="submit" className="btn-primary" disabled={action.busy}>
          Cancelar apartado
        </button>
      </form>
    </Modal>
  );
}

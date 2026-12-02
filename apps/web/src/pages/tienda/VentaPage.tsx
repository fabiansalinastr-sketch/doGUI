import { ArrowLeftRight, Ban, Printer } from 'lucide-react';
import {
  formatCents,
  formatRate,
  PAY_METHOD_LABELS,
  type PayMethod,
  type SaleDto,
} from '@dogui/shared';
import { type FormEvent, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { ErrorText, Field, Modal, Select, TextInput } from '@/components/ui';
import { useAction, useApiGet } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';
import { ElectronicHeader } from '@/components/ElectronicHeader';
import { ic } from '@/lib/icon';

const ID_LABEL: Record<string, string> = {
  CONSUMIDOR_FINAL: 'Identificación',
  CEDULA: 'Cédula',
  RUC: 'RUC',
  TELEFONO: 'Teléfono',
};

const when = (iso: string) =>
  new Date(iso).toLocaleString('es-EC', { dateStyle: 'short', timeStyle: 'short' });

/**
 * Comprobante de una venta de tienda en formato ticket de 80 mm. Con ?imprimir=1 se imprime al
 * abrir (y con &cerrar=1 la pestaña se cierra sola). El dueño puede anularla desde aquí.
 */
export function VentaPage() {
  const { id } = useParams<{ id: string }>();
  const [params] = useSearchParams();
  const { me } = useAuth();
  const sale = useApiGet<SaleDto>(`/sales/${id}`);
  const [voiding, setVoiding] = useState(false);

  useEffect(() => {
    if (!sale.data || params.get('imprimir') !== '1') return;
    const close = () => {
      if (params.get('cerrar') === '1') window.close();
    };
    window.addEventListener('afterprint', close);
    const t = window.setTimeout(() => window.print(), 300);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('afterprint', close);
    };
  }, [sale.data, params]);

  if (sale.error) return <p className="p-6 text-red-300">{sale.error}</p>;
  if (!sale.data) return <p className="p-6 text-slate-400">Cargando comprobante…</p>;
  const s = sale.data;
  const b = s.business;
  const line = (label: string, cents: number, bold = false) => (
    <div className={`flex justify-between ${bold ? 'font-bold' : ''}`}>
      <span>{label}</span>
      <span>{formatCents(cents)}</span>
    </div>
  );

  return (
    <div className="receipt-page flex min-h-screen flex-col items-center gap-4 bg-slate-300 py-6 print:bg-white print:py-0">
      <div className="no-print flex flex-wrap justify-center gap-2">
        <button type="button" className="btn-primary" onClick={() => window.print()}>
          <Printer className={ic} aria-hidden /> Imprimir
        </button>
        <Link to="/tienda/vender" className="btn-secondary">
          Vender
        </Link>
        <Link to="/tienda/ventas" className="btn-secondary">
          Ventas
        </Link>
        {s.status === 'VENDIDA' &&
          s.items.some((i) => i.variantId && i.quantity > i.returnedQty) && (
            <Link to={`/tienda/vender?cambio=${s.id}`} className="btn-secondary">
              <ArrowLeftRight className={ic} aria-hidden /> Cambio
            </Link>
          )}
        {s.status === 'VENDIDA' && me?.user.role === 'DUENO' && (
          <button type="button" className="btn-secondary" onClick={() => setVoiding(true)}>
            <Ban className={ic} aria-hidden /> Anular
          </button>
        )}
      </div>
      {(s.exchangeOf || s.exchanges.length > 0) && (
        <div className="no-print flex max-w-sm flex-col gap-1 text-center text-sm text-slate-800">
          {s.exchangeOf && (
            <p>
              Cambio de la venta{' '}
              <Link to={`/tienda/venta/${s.exchangeOf.id}`} className="font-semibold underline">
                {s.exchangeOf.number}
              </Link>
            </p>
          )}
          {s.exchanges.map((x) => (
            <p key={x.id}>
              {x.voided ? 'Cambio anulado' : 'Tuvo un cambio'}:{' '}
              <Link to={`/tienda/venta/${x.id}`} className="font-semibold underline">
                {x.number}
              </Link>
            </p>
          ))}
        </div>
      )}
      {s.status === 'VENDIDA' && me?.user.role !== 'DUENO' && (
        <p className="no-print max-w-sm text-center text-sm text-slate-700">
          Para anular esta venta, el dueño debe ingresar con su PIN.
        </p>
      )}

      <article className="receipt w-[80mm] bg-white p-[4mm] font-mono text-[11px] leading-snug text-black shadow-xl print:shadow-none">
        <header className="text-center">
          <p className="text-[14px] font-bold">{b.name}</p>
          {b.legalName && b.legalName !== b.name && <p>{b.legalName}</p>}
          {b.ruc && <p>RUC {b.ruc}</p>}
          {b.address && <p>{b.address}</p>}
          {b.phone && <p>Tel. {b.phone}</p>}
        </header>

        <hr className="my-2 border-dashed border-black" />
        <ElectronicHeader number={s.number} electronic={s.electronic} />
        {s.voided && <p className="mt-1 text-center text-[14px] font-bold">*** ANULADA ***</p>}
        <hr className="my-2 border-dashed border-black" />

        <p>Fecha: {when(s.createdAt)}</p>
        <p>Atendió: {s.byName}</p>
        <p>Cliente: {s.customer.name}</p>
        {s.customer.aNombreDe && <p>A nombre de: {s.customer.aNombreDe}</p>}
        <p>
          {ID_LABEL[s.customer.idType]}: {s.customer.idNumber}
        </p>
        {s.customer.email && <p>{s.customer.email}</p>}

        <hr className="my-2 border-dashed border-black" />
        <div className="flex justify-between font-bold">
          <span>Cant. Detalle</span>
          <span>Total</span>
        </div>
        {s.items.map((i) => (
          <div key={i.id} className="flex justify-between gap-2">
            <span>
              {i.quantity} {i.productName}
              <span className="block pl-3 text-[10px]">
                {i.variantLabel} · {formatCents(i.unitPriceCents)} c/u
                {i.returnedQty > 0 &&
                  ` · ${i.returnedQty === 1 ? 'cambiada' : 'cambiadas'}: ${i.returnedQty}`}
              </span>
            </span>
            <span className="shrink-0">{formatCents(i.totalCents)}</span>
          </div>
        ))}
        {s.layaway && (
          <p className="mt-1 font-bold">
            Apartado #{s.layaway.number}: pagado con abonos ({formatCents(s.layaway.paidCents)})
          </p>
        )}
        {s.exchangeOf && (
          <div className="mt-1">
            <p className="font-bold">Devuelve (venta {s.exchangeOf.number}):</p>
            {s.exchangeOf.returns.map((r, k) => (
              <p key={k} className="pl-3">
                {r.quantity} {r.productName} {r.variantLabel}
              </p>
            ))}
          </div>
        )}

        <hr className="my-2 border-dashed border-black" />
        {line('Subtotal', s.grossCents)}
        {s.discountCents > 0 &&
          line(`Descuento${s.discountReason ? ` (${s.discountReason})` : ''}`, -s.discountCents)}
        {s.byRate.map((g) => (
          <div key={`b${g.ivaRateBp}`}>{line(`Base ${formatRate(g.ivaRateBp)}`, g.baseCents)}</div>
        ))}
        {s.byRate
          .filter((g) => g.ivaRateBp > 0)
          .map((g) => (
            <div key={`i${g.ivaRateBp}`}>{line(`IVA ${formatRate(g.ivaRateBp)}`, g.ivaCents)}</div>
          ))}
        <div className="mt-1 flex justify-between text-[14px] font-bold">
          <span>TOTAL</span>
          <span>{formatCents(s.totalCents)}</span>
        </div>

        {s.payments.length > 0 && <hr className="my-2 border-dashed border-black" />}
        {s.payments.map((p, idx) => (
          <div key={idx}>
            <div className="flex justify-between">
              <span>{PAY_METHOD_LABELS[p.method]}</span>
              <span>{formatCents(p.amountCents)}</span>
            </div>
            {p.method === 'EFECTIVO' &&
              p.receivedCents !== null &&
              p.receivedCents !== p.amountCents && (
                <div className="flex justify-between pl-2">
                  <span>Recibido</span>
                  <span>{formatCents(p.receivedCents)}</span>
                </div>
              )}
            {p.reference && <p className="pl-2">Ref. {p.reference}</p>}
            {p.payerName && <p className="pl-2">Titular: {p.payerName}</p>}
          </div>
        ))}
        {s.changeCents > 0 && line('Vuelto', s.changeCents, true)}

        {s.voided && (
          <>
            <hr className="my-2 border-dashed border-black" />
            <p>Anulada: {when(s.voided.at)}</p>
            {s.voidElectronic && (
              <p>
                Nota de crédito {s.voidElectronic.number} ·{' '}
                {s.voidElectronic.status === 'AUTORIZADO' ? 'autorizada por el SRI' : 'en trámite'}
              </p>
            )}
            <p>Por: {s.voided.byName}</p>
            <p>Motivo: {s.voided.reason}</p>
            <p>Devuelto en {PAY_METHOD_LABELS[s.voided.refundMethod].toLowerCase()}</p>
          </>
        )}
        <hr className="my-2 border-dashed border-black" />
        <p className="text-center">¡Gracias por su compra!</p>
        <p className="text-center text-[10px]">Cambios con este comprobante.</p>
      </article>

      {voiding && (
        <VoidModal
          sale={s}
          onClose={() => setVoiding(false)}
          onDone={(r) => {
            sale.setData(r);
            setVoiding(false);
          }}
        />
      )}
    </div>
  );
}

function VoidModal({
  sale,
  onClose,
  onDone,
}: {
  sale: SaleDto;
  onClose(): void;
  onDone(s: SaleDto): void;
}) {
  const action = useAction();
  const [reason, setReason] = useState('');
  const [method, setMethod] = useState<PayMethod>(sale.payments[0]?.method ?? 'EFECTIVO');

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await action.run(() =>
      apiFetch<SaleDto>(`/sales/${sale.id}/void`, {
        method: 'POST',
        body: { reason, refundMethod: method },
      }),
    );
    if (r) onDone(r);
  }

  return (
    <Modal open title={`Anular venta ${sale.number}`} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-slate-300">
          Las prendas vuelven al stock y se devuelven <b>{formatCents(sale.totalCents)}</b> desde la
          caja abierta.
        </p>
        <Field
          label="Motivo"
          hint="Ej.: talla equivocada, prenda con falla, el cliente se arrepintió."
        >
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
        <Field label="Cómo se devuelve el dinero">
          {(id) => (
            <Select id={id} value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}>
              {(['EFECTIVO', 'TARJETA', 'TRANSFERENCIA'] as const).map((m) => (
                <option key={m} value={m}>
                  {PAY_METHOD_LABELS[m]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <ErrorText>{action.error}</ErrorText>
        <button type="submit" className="btn-primary" disabled={action.busy}>
          Anular venta
        </button>
      </form>
    </Modal>
  );
}

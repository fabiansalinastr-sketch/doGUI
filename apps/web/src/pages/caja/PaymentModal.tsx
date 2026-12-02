import { Check, Printer } from 'lucide-react';
import {
  plural,
  type CustomerDto,
  formatCents,
  parseToCents,
  PAY_METHOD_LABELS,
  type CustomerInput,
  type PaymentInput,
  type PayMethod,
  validarCedula,
  validarRuc,
  validarTelefonoEc,
} from '@dogui/shared';
import { useEffect, useState } from 'react';
import { ProofPhotoButton } from '@/components/ProofPhoto';
import { ErrorText, Field, Modal, TextInput } from '@/components/ui';
import { useAction } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';
import { uuid } from '@/lib/uuid';
import { getAutoPrint, openReceiptToPrint, setAutoPrint } from '@/lib/autoPrint';
import { ic } from '@/lib/icon';

type IdType = 'CONSUMIDOR_FINAL' | 'CEDULA' | 'RUC' | 'TELEFONO';

const ID_LABELS: Record<IdType, string> = {
  CONSUMIDOR_FINAL: 'Consumidor final',
  CEDULA: 'Cédula',
  RUC: 'RUC',
  TELEFONO: 'Teléfono',
};

interface Line {
  key: string;
  method: PayMethod;
  amount: string;
  received: string;
  reference: string;
  /** Transferencia: titular y foto del comprobante. */
  payerName: string;
  proofMediaId: string | null;
}

const money = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');

/** Billetes "redondos" mayores o iguales al monto, para el vuelto rápido. */
function quickCash(amount: number): number[] {
  const opts = [500, 1000, 2000, 5000].map((step) => Math.ceil(amount / step) * step);
  return [...new Set(opts.filter((v) => v > amount))].slice(0, 3);
}

function validId(type: IdType, v: string): boolean {
  const s = v.replace(/[\s-]/g, '');
  if (type === 'CEDULA') return validarCedula(s);
  if (type === 'RUC') return validarRuc(s);
  if (type === 'TELEFONO') return validarTelefonoEc(s);
  return true;
}

/** Lo que devuelve un cobro: para mostrar el vuelto y abrir el comprobante. */
export interface PaidResult {
  changeCents: number;
  number: string;
  /** Dirección del comprobante para imprimir (sin parámetros). */
  printPath: string;
  /** Aviso extra (ej.: «La mesa quedó libre»). */
  note?: string | null;
}

/**
 * Cobro: cliente del comprobante y pagos (efectivo con vuelto, tarjeta, transferencia con foto).
 * Sirve para la cuenta de un restaurante y para una venta de tienda: quien lo usa decide cómo
 * se registra el cobro (`submit`).
 */
export function PaymentModal({
  totalCents,
  title,
  limitCents,
  submit,
  onClose,
  onPaid,
}: {
  totalCents: number;
  title: string;
  limitCents: number;
  submit(body: { customer: CustomerInput; payments: PaymentInput[] }): Promise<PaidResult>;
  onClose(): void;
  onPaid(): void;
}) {
  const action = useAction();
  // El total se fija al abrir: al cobrar, quien abrió el cobro puede vaciar su carrito o
  // recargar la cuenta, y el aviso de «Cobro registrado» debe seguir mostrando lo cobrado.
  const [total] = useState(totalCents);
  const overLimit = total > limitCents;

  const [idType, setIdType] = useState<IdType>(overLimit ? 'CEDULA' : 'CONSUMIDOR_FINAL');
  const [idNumber, setIdNumber] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [found, setFound] = useState<CustomerDto | null>(null);
  const [lines, setLines] = useState<Line[]>([
    {
      key: uuid(),
      method: 'EFECTIVO',
      amount: money(total),
      received: '',
      reference: '',
      payerName: '',
      proofMediaId: null,
    },
  ]);
  const [result, setResult] = useState<PaidResult | null>(null);
  const [autoPrint, setAutoPrintState] = useState(getAutoPrint);
  const [printBlocked, setPrintBlocked] = useState(false);

  const idOk = idType === 'CONSUMIDOR_FINAL' || validId(idType, idNumber);

  // Busca al cliente cuando la identificación es válida (para no volver a pedir sus datos).
  useEffect(() => {
    setFound(null);
    if (idType === 'CONSUMIDOR_FINAL' || !validId(idType, idNumber)) return;
    let alive = true;
    void apiFetch<CustomerDto | undefined>(
      `/customers/lookup?q=${encodeURIComponent(idNumber.trim())}`,
    )
      .then((c) => {
        if (!alive || !c) return;
        setFound(c);
        setName((n) => n || c.name || '');
        setEmail((e) => e || c.email || '');
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [idType, idNumber]);

  const parsed = lines.map((l) => ({
    ...l,
    amountCents: parseToCents(l.amount) ?? NaN,
    receivedCents: l.received.trim() ? (parseToCents(l.received) ?? NaN) : null,
  }));
  const paidSum = parsed.reduce(
    (s, l) => s + (Number.isFinite(l.amountCents) ? l.amountCents : 0),
    0,
  );
  const remaining = total - paidSum;
  const change = parsed.reduce(
    (s, l) =>
      l.method === 'EFECTIVO' && l.receivedCents !== null && Number.isFinite(l.receivedCents)
        ? s + Math.max(0, l.receivedCents - l.amountCents)
        : s,
    0,
  );
  const linesOk = parsed.every(
    (l) =>
      Number.isFinite(l.amountCents) &&
      l.amountCents > 0 &&
      (l.receivedCents === null ||
        (Number.isFinite(l.receivedCents) && l.receivedCents >= l.amountCents)),
  );
  const needsName = (idType === 'CEDULA' || idType === 'RUC') && !found && !name.trim();
  const canPay = total === 0 ? idOk : idOk && linesOk && remaining === 0 && !needsName;

  const update = (key: string, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  function addLine() {
    const rest = Math.max(remaining, 0);
    setLines((ls) => [
      ...ls,
      {
        key: uuid(),
        method: 'TARJETA',
        amount: rest > 0 ? money(rest) : '',
        received: '',
        reference: '',
        payerName: '',
        proofMediaId: null,
      },
    ]);
  }

  async function pay() {
    const body: { customer: CustomerInput; payments: PaymentInput[] } = {
      customer:
        idType === 'CONSUMIDOR_FINAL'
          ? { idType, name: name.trim() || null }
          : {
              idType,
              idNumber: idNumber.trim(),
              name: name.trim() || null,
              email: email.trim() || null,
            },
      payments:
        total === 0
          ? []
          : parsed.map((l) => ({
              method: l.method,
              amountCents: l.amountCents,
              receivedCents: l.method === 'EFECTIVO' ? (l.receivedCents ?? l.amountCents) : null,
              reference: l.reference.trim() || null,
              ...(l.method === 'TRANSFERENCIA'
                ? { payerName: l.payerName.trim() || null, proofMediaId: l.proofMediaId }
                : {}),
            })),
    };
    const r = await action.run(() => submit(body));
    if (r) {
      setResult(r);
      onPaid();
      if (autoPrint && !openReceiptToPrint(r.printPath)) setPrintBlocked(true);
    }
  }

  if (result) {
    return (
      <Modal open title="Cobro registrado" onClose={onClose}>
        <p className="text-3xl font-extrabold text-emerald-300">
          <Check className={ic} aria-hidden /> {formatCents(total)}
        </p>
        {result.changeCents > 0 && (
          <p className="rounded-2xl bg-amber-500 p-4 text-center text-3xl font-extrabold text-slate-950">
            Vuelto: {formatCents(result.changeCents)}
          </p>
        )}
        <p className="text-slate-300">Comprobante {result.number}</p>
        {result.note && <p className="font-bold text-emerald-300">{result.note}</p>}
        {printBlocked && (
          <p className="text-sm text-amber-300">
            El navegador bloqueó la impresión automática: permite las ventanas emergentes de doGui o
            usa el botón Imprimir.
          </p>
        )}
        <div className="grid grid-cols-2 gap-2">
          <a
            href={`${result.printPath}?imprimir=1`}
            target="_blank"
            rel="noreferrer"
            className="btn-secondary"
          >
            <Printer className={ic} aria-hidden /> Imprimir
          </a>
          <button type="button" className="btn-primary" onClick={onClose}>
            Listo
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open
      title={title}
      onClose={onClose}
      footer={
        <div className="flex w-full flex-col gap-2">
          <label className="flex min-h-touch cursor-pointer items-center gap-3 text-slate-300">
            <input
              type="checkbox"
              className="h-5 w-5"
              checked={autoPrint}
              onChange={(e) => {
                setAutoPrint(e.target.checked);
                setAutoPrintState(e.target.checked);
              }}
            />
            Imprimir el comprobante al cobrar (en este equipo)
          </label>
          <button
            type="button"
            className="btn-primary h-14 flex-1 text-xl"
            disabled={!canPay || action.busy}
            onClick={pay}
          >
            {action.busy
              ? 'Cobrando…'
              : remaining > 0
                ? `Faltan ${formatCents(remaining)}`
                : remaining < 0
                  ? `Sobran ${formatCents(-remaining)}`
                  : 'Confirmar cobro'}
          </button>
        </div>
      }
    >
      {/* ───── Cliente ───── */}
      <section className="flex flex-col gap-3">
        <h3 className="font-extrabold">Comprobante a nombre de</h3>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(Object.keys(ID_LABELS) as IdType[]).map((t) => {
            const blocked = overLimit && (t === 'CONSUMIDOR_FINAL' || t === 'TELEFONO');
            return (
              <button
                key={t}
                type="button"
                disabled={blocked}
                onClick={() => setIdType(t)}
                className={`${idType === t ? 'btn-selected' : 'btn-secondary'} text-base`}
              >
                {ID_LABELS[t]}
              </button>
            );
          })}
        </div>
        {overLimit && (
          <p className="text-sm text-amber-300">
            Sobre {formatCents(limitCents)} el comprobante debe llevar cédula o RUC.
          </p>
        )}
        {idType === 'TELEFONO' && (
          <p className="text-sm text-slate-400">
            Con teléfono se registra al cliente (clientes frecuentes), pero el comprobante sale a
            «Consumidor final».
          </p>
        )}
        {idType === 'CONSUMIDOR_FINAL' && (
          <Field
            label="A nombre de (opcional)"
            hint="Sale en el comprobante; no cambia los datos del SRI."
          >
            {(id) => (
              <TextInput
                id={id}
                value={name}
                maxLength={150}
                placeholder="Ej.: Andrea"
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
        )}
        {idType !== 'CONSUMIDOR_FINAL' && (
          <>
            <Field label={ID_LABELS[idType]}>
              {(id) => (
                <TextInput
                  id={id}
                  inputMode="numeric"
                  autoFocus
                  value={idNumber}
                  maxLength={idType === 'RUC' ? 13 : 10}
                  onChange={(e) => setIdNumber(e.target.value.replace(/\D/g, ''))}
                  className={idNumber && !idOk ? 'border-red-500' : ''}
                />
              )}
            </Field>
            {idNumber.length >= (idType === 'RUC' ? 13 : 10) && !idOk && (
              <p className="font-semibold text-red-300">
                {idType === 'TELEFONO'
                  ? 'El teléfono no es válido.'
                  : `${ID_LABELS[idType]} no válida: revisa el dígito verificador.`}
              </p>
            )}
            {found && (
              <p className="rounded-xl bg-emerald-950/60 p-3 text-emerald-200">
                Cliente registrado: <b>{found.name ?? 'sin nombre'}</b> ·{' '}
                {plural(found.visits, 'visita', 'visitas')} · {formatCents(found.totalSpentCents)}
              </p>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field
                label={
                  idType === 'RUC' ? 'Razón social' : `Nombre${needsName ? ' (obligatorio)' : ''}`
                }
              >
                {(id) => (
                  <TextInput
                    id={id}
                    value={name}
                    maxLength={150}
                    onChange={(e) => setName(e.target.value)}
                  />
                )}
              </Field>
              <Field label="Correo (opcional)">
                {(id) => (
                  <TextInput
                    id={id}
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                )}
              </Field>
            </div>
          </>
        )}
      </section>

      {/* ───── Pagos ───── */}
      {total > 0 && (
        <section className="flex flex-col gap-3">
          <h3 className="font-extrabold">Pago</h3>
          {lines.map((l, idx) => {
            const p = parsed[idx]!;
            return (
              <div key={l.key} className="flex flex-col gap-2 rounded-2xl bg-slate-800 p-3">
                <div className="grid grid-cols-3 gap-2">
                  {(['EFECTIVO', 'TARJETA', 'TRANSFERENCIA'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => update(l.key, { method: m, received: '' })}
                      className={`${l.method === m ? 'btn-selected' : 'btn-secondary'} px-2 text-base`}
                    >
                      {PAY_METHOD_LABELS[m]}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Field label="Monto">
                    {(id) => (
                      <TextInput
                        id={id}
                        inputMode="decimal"
                        value={l.amount}
                        onChange={(e) => update(l.key, { amount: e.target.value })}
                        className="text-xl font-extrabold"
                      />
                    )}
                  </Field>
                  {l.method === 'EFECTIVO' ? (
                    <Field label="Recibido">
                      {(id) => (
                        <TextInput
                          id={id}
                          inputMode="decimal"
                          placeholder="Exacto"
                          value={l.received}
                          onChange={(e) => update(l.key, { received: e.target.value })}
                          className="text-xl font-extrabold"
                        />
                      )}
                    </Field>
                  ) : (
                    <Field label="Referencia (opcional)">
                      {(id) => (
                        <TextInput
                          id={id}
                          value={l.reference}
                          maxLength={60}
                          placeholder={
                            l.method === 'TARJETA' ? 'N.º de voucher' : 'N.º de transferencia'
                          }
                          onChange={(e) => update(l.key, { reference: e.target.value })}
                        />
                      )}
                    </Field>
                  )}
                </div>
                {l.method === 'TRANSFERENCIA' && (
                  <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
                    <Field label="Titular de la cuenta (opcional)">
                      {(id) => (
                        <TextInput
                          id={id}
                          value={l.payerName}
                          maxLength={100}
                          placeholder="Quién transfirió"
                          onChange={(e) => update(l.key, { payerName: e.target.value })}
                        />
                      )}
                    </Field>
                    <ProofPhotoButton
                      value={l.proofMediaId}
                      onChange={(proofMediaId) => update(l.key, { proofMediaId })}
                    />
                  </div>
                )}
                {l.method === 'EFECTIVO' && Number.isFinite(p.amountCents) && p.amountCents > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    {quickCash(p.amountCents).map((v) => (
                      <button
                        key={v}
                        type="button"
                        className="min-h-touch rounded-full bg-slate-700 px-4 font-bold"
                        onClick={() => update(l.key, { received: money(v) })}
                      >
                        {formatCents(v)}
                      </button>
                    ))}
                    {p.receivedCents !== null &&
                      Number.isFinite(p.receivedCents) &&
                      p.receivedCents < p.amountCents && (
                        <span className="font-semibold text-red-300">Recibido menor al monto</span>
                      )}
                  </div>
                )}
                {lines.length > 1 && (
                  <button
                    type="button"
                    className="btn self-start text-base text-red-300"
                    onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                  >
                    Quitar este pago
                  </button>
                )}
              </div>
            );
          })}
          {lines.length < 4 && (
            <button type="button" className="btn-secondary text-base" onClick={addLine}>
              + Otro método (pago mixto)
            </button>
          )}
          {change > 0 && (
            <p className="rounded-2xl bg-amber-500 p-3 text-center text-2xl font-extrabold text-slate-950">
              Vuelto: {formatCents(change)}
            </p>
          )}
        </section>
      )}
      <ErrorText>{action.error}</ErrorText>
    </Modal>
  );
}

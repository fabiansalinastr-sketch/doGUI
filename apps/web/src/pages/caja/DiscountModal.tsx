import { type BillDto, formatCents, parseToCents } from '@dogui/shared';
import { useState } from 'react';
import { ErrorText, Field, Modal, TextInput } from '@/components/ui';
import { useAction } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';

const REASONS = [
  'Cliente frecuente',
  'Compensación por demora',
  'Cortesía de la casa',
  'Error en el pedido',
];

/** Descuento por monto o porcentaje, con motivo obligatorio (solo dueño y cajero). */
export function DiscountModal({
  bill,
  onClose,
  onSaved,
}: {
  bill: BillDto;
  onClose(): void;
  onSaved(): void;
}) {
  const action = useAction();
  const [type, setType] = useState<'PORCENTAJE' | 'MONTO'>(bill.discountType ?? 'PORCENTAJE');
  const [value, setValue] = useState(
    bill.discountValue
      ? bill.discountType === 'PORCENTAJE'
        ? String(bill.discountValue / 100)
        : (bill.discountValue / 100).toFixed(2).replace('.', ',')
      : '',
  );
  const [reason, setReason] = useState(bill.discountReason ?? '');

  // "10" → 1000 puntos básicos (10 %) o 1000 centavos ($10,00): misma conversión.
  const parsed = parseToCents(value);
  const preview =
    parsed === null
      ? null
      : type === 'PORCENTAJE'
        ? Math.round((bill.grossCents * parsed) / 10_000)
        : parsed;

  async function save(remove = false) {
    const body = remove ? { type: null } : { type, value: parsed, reason: reason.trim() };
    if (!remove && (parsed === null || parsed <= 0)) {
      action.setError(
        type === 'PORCENTAJE'
          ? 'Escribe el porcentaje, por ejemplo 10.'
          : 'Escribe el monto, por ejemplo 2,00.',
      );
      return;
    }
    if (await action.run(() => apiFetch(`/bills/${bill.id}/discount`, { method: 'POST', body })))
      onSaved();
  }

  return (
    <Modal open title="Descuento" onClose={onClose}>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          className={type === 'PORCENTAJE' ? 'btn-selected' : 'btn-secondary'}
          onClick={() => setType('PORCENTAJE')}
        >
          Porcentaje (%)
        </button>
        <button
          type="button"
          className={type === 'MONTO' ? 'btn-selected' : 'btn-secondary'}
          onClick={() => setType('MONTO')}
        >
          Monto ($)
        </button>
      </div>
      <Field
        label={type === 'PORCENTAJE' ? 'Porcentaje' : 'Monto (USD)'}
        hint={`Sobre el subtotal de ${formatCents(bill.grossCents)}, antes de impuestos.`}
      >
        {(id) => (
          <TextInput
            id={id}
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="text-2xl font-extrabold"
          />
        )}
      </Field>
      {preview !== null && preview > 0 && (
        <p className="text-lg font-semibold text-amber-300">Descuento: {formatCents(preview)}</p>
      )}
      <Field label="Motivo (obligatorio)">
        {(id) => (
          <TextInput
            id={id}
            value={reason}
            maxLength={200}
            onChange={(e) => setReason(e.target.value)}
          />
        )}
      </Field>
      <div className="flex flex-wrap gap-2">
        {REASONS.map((r) => (
          <button
            key={r}
            type="button"
            className="min-h-touch rounded-full bg-slate-700 px-4 font-semibold"
            onClick={() => setReason(r)}
          >
            {r}
          </button>
        ))}
      </div>
      <ErrorText>{action.error}</ErrorText>
      <div className="flex gap-2">
        {bill.discountCents > 0 && (
          <button
            type="button"
            className="btn-secondary flex-1"
            onClick={() => void save(true)}
            disabled={action.busy}
          >
            Quitar descuento
          </button>
        )}
        <button
          type="button"
          className="btn-primary flex-1"
          onClick={() => void save()}
          disabled={action.busy || reason.trim().length < 3}
        >
          Aplicar
        </button>
      </div>
    </Modal>
  );
}

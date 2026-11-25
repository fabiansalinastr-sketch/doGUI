import { PAY_METHOD_LABELS, PayMethod } from '@dogui/shared';
import { Field, Select, TextInput } from '@/components/ui';
import { type DepositForm } from '@/lib/deposit';

/** Monto y forma de pago de un abono (efectivo con lo recibido, o tarjeta/transferencia). */
export function DepositFields({
  value,
  onChange,
  optional = false,
}: {
  value: DepositForm;
  onChange(v: DepositForm): void;
  optional?: boolean;
}) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Field label={optional ? 'Abono (opcional, USD)' : 'Abono (USD)'}>
        {(id) => (
          <TextInput
            id={id}
            inputMode="decimal"
            placeholder={optional ? 'Sin abono' : '10,00'}
            value={value.amount}
            onChange={(e) => onChange({ ...value, amount: e.target.value })}
          />
        )}
      </Field>
      <Field label="Forma de pago">
        {(id) => (
          <Select
            id={id}
            value={value.method}
            onChange={(e) => onChange({ ...value, method: e.target.value as PayMethod })}
          >
            {Object.values(PayMethod).map((m) => (
              <option key={m} value={m}>
                {PAY_METHOD_LABELS[m]}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {value.method === 'EFECTIVO' ? (
        <Field label="Recibido (para el vuelto)" hint="Vacío: exacto.">
          {(id) => (
            <TextInput
              id={id}
              inputMode="decimal"
              value={value.received}
              onChange={(e) => onChange({ ...value, received: e.target.value })}
            />
          )}
        </Field>
      ) : (
        <Field label="Referencia (opcional)">
          {(id) => (
            <TextInput
              id={id}
              value={value.reference}
              onChange={(e) => onChange({ ...value, reference: e.target.value })}
            />
          )}
        </Field>
      )}
    </div>
  );
}

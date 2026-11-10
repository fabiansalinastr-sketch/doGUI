import {
  type CreditNoteDto,
  formatCents,
  type InvoiceDto,
  PAY_METHOD_LABELS,
  PayMethod,
} from '@dogui/shared';
import { type FormEvent, useState } from 'react';
import { ErrorText, Field, Modal, Select, TextArea } from '@/components/ui';
import { useAction } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';

/**
 * Anular un comprobante con nota de crédito. La cuenta deja de contar como venta y lo devuelto
 * se descuenta de la caja abierta.
 */
export function CreditNoteModal({
  open,
  invoice,
  onClose,
  onDone,
}: {
  open: boolean;
  invoice: InvoiceDto;
  onClose(): void;
  onDone(note: CreditNoteDto): void;
}) {
  const action = useAction();
  const [reason, setReason] = useState('');
  // Por defecto se devuelve como se cobró (el método con el mayor monto).
  const [method, setMethod] = useState<PayMethod>(
    () =>
      [...invoice.payments].sort((a, b) => b.amountCents - a.amountCents)[0]?.method ??
      PayMethod.EFECTIVO,
  );

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (reason.trim().length < 3) {
      action.setError('Escribe el motivo de la anulación.');
      return;
    }
    const note = await action.run(() =>
      apiFetch<CreditNoteDto>(`/invoices/${invoice.id}/credit-note`, {
        method: 'POST',
        body: { reason: reason.trim(), refundMethod: method },
      }),
    );
    if (note) onDone(note);
  }

  return (
    <Modal
      open={open}
      title={`Anular comprobante ${invoice.number}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="submit"
            form="nota-credito"
            className="btn bg-red-700 text-white hover:bg-red-800"
            disabled={action.busy}
          >
            {action.busy
              ? 'Anulando…'
              : `Anular y devolver ${formatCents(invoice.totals.totalCents)}`}
          </button>
        </>
      }
    >
      <form id="nota-credito" onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-slate-300">
          Se emite una nota de crédito por el total. La venta sale de los reportes y lo devuelto se
          descuenta de la caja abierta. No se puede deshacer.
        </p>
        <Field label="Motivo">
          {(id) => (
            <TextArea
              id={id}
              required
              maxLength={300}
              placeholder="Ej.: cobro duplicado, el cliente no recibió el plato"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
        <Field label="¿Cómo se devuelve el dinero?">
          {(id) => (
            <Select id={id} value={method} onChange={(e) => setMethod(e.target.value as PayMethod)}>
              {Object.values(PayMethod).map((m) => (
                <option key={m} value={m}>
                  {PAY_METHOD_LABELS[m]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <ErrorText>{action.error}</ErrorText>
      </form>
    </Modal>
  );
}

import { parseToCents, type PaymentInput, type PayMethod } from '@dogui/shared';

export interface DepositForm {
  amount: string;
  method: PayMethod;
  received: string;
  reference: string;
}

/** Convierte el formulario del abono en pagos para la API (o un error para mostrar). */
export function depositPayments(
  v: DepositForm,
): { payments: PaymentInput[]; amount: number } | { error: string } {
  if (!v.amount.trim()) return { payments: [], amount: 0 };
  const amount = parseToCents(v.amount);
  if (amount === null || amount <= 0) return { error: 'Escribe el abono, por ejemplo 10,00.' };
  const received = v.received.trim() ? parseToCents(v.received) : null;
  if (v.method === 'EFECTIVO' && v.received.trim() && (received === null || received < amount)) {
    return { error: 'Lo recibido debe ser al menos el abono.' };
  }
  return {
    amount,
    payments: [
      {
        method: v.method,
        amountCents: amount,
        receivedCents: v.method === 'EFECTIVO' ? (received ?? amount) : null,
        reference: v.method === 'EFECTIVO' ? null : v.reference.trim() || null,
      },
    ],
  };
}

export const EMPTY_DEPOSIT: DepositForm = {
  amount: '',
  method: 'EFECTIVO',
  received: '',
  reference: '',
};

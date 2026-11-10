import { ArrowLeft, Search } from 'lucide-react';
import { formatCents, type InvoiceListItemDto } from '@dogui/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppShell } from '@/components/AppShell';
import { ErrorText, TextInput } from '@/components/ui';
import { useApiGet } from '@/hooks/useApi';
import { ic } from '@/lib/icon';

function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat('es-EC', {
    timeZone: 'America/Guayaquil',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(iso));
}

/** Comprobantes emitidos (los últimos 50 o los que coinciden con la búsqueda). */
export function InvoiceListPage() {
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  // Espera a que se deje de escribir antes de buscar.
  useEffect(() => {
    const t = window.setTimeout(() => setTerm(q.trim()), 300);
    return () => window.clearTimeout(t);
  }, [q]);
  const list = useApiGet<InvoiceListItemDto[]>(
    term ? `/invoices?q=${encodeURIComponent(term)}` : '/invoices',
  );

  return (
    <AppShell title="Comprobantes">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-4">
        <Link to="/caja" className="btn-secondary self-start text-base">
          <ArrowLeft className={ic} aria-hidden /> Caja
        </Link>
        <label className="relative">
          <span className="sr-only">Buscar comprobante</span>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400"
            aria-hidden
          />
          <TextInput
            className="pl-10"
            placeholder="Número, cliente o cédula/RUC"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <p className="text-sm text-slate-400">
          Para anular uno, ábrelo: el dueño puede emitir la nota de crédito desde ahí.
        </p>
        <ErrorText>{list.error}</ErrorText>
        {list.data && list.data.length === 0 && (
          <p className="rounded-2xl bg-slate-900 p-4 text-slate-400">
            {term ? 'Ningún comprobante coincide.' : 'Todavía no hay comprobantes.'}
          </p>
        )}
        <ul className="flex flex-col gap-2">
          {list.data?.map((i) => (
            <li key={i.id}>
              <Link
                to={`/comprobante/${i.id}`}
                className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl bg-slate-900 p-4 hover:bg-slate-800"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-bold tabular-nums">{i.number}</p>
                  <p className="truncate text-sm text-slate-400">
                    {formatDateTime(i.issuedAt)} · {i.tableName} · #{i.orderNumber} ·{' '}
                    {i.customerName}
                  </p>
                </div>
                {i.creditNoteNumber && (
                  <span className="rounded-full bg-red-950 px-3 py-1 text-sm font-bold text-red-300">
                    Anulado
                  </span>
                )}
                <span
                  className={`text-lg font-extrabold tabular-nums ${i.creditNoteNumber ? 'text-slate-500 line-through' : ''}`}
                >
                  {formatCents(i.totalCents)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </AppShell>
  );
}

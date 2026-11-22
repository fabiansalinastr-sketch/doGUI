import { Search } from 'lucide-react';
import { formatCents, type SaleListItemDto } from '@dogui/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ErrorText, TextInput } from '@/components/ui';
import { useApiGet } from '@/hooks/useApi';

const when = (iso: string) =>
  new Date(iso).toLocaleString('es-EC', { dateStyle: 'short', timeStyle: 'short' });

/** Ventas de la tienda (las 100 más recientes): abrir el comprobante para reimprimir o anular. */
export function VentasPage() {
  const [q, setQ] = useState('');
  const term = q.trim();
  const list = useApiGet<SaleListItemDto[]>(
    `/sales${term ? `?${new URLSearchParams({ q: term })}` : ''}`,
  );

  return (
    <>
      <h2 className="text-2xl font-bold">Ventas</h2>
      <label className="relative block">
        <Search
          className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500"
          aria-hidden
        />
        <TextInput
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por número, cliente o cédula"
          aria-label="Buscar ventas"
          className="pl-12"
        />
      </label>
      <ErrorText>{list.error}</ErrorText>
      {list.data && list.data.length === 0 && (
        <p className="rounded-2xl bg-slate-900 p-6 text-center text-slate-400">
          {term ? 'Nada coincide con la búsqueda.' : 'Aún no hay ventas.'}
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {(list.data ?? []).map((s) => (
          <li key={s.id}>
            <Link
              to={`/tienda/venta/${s.id}`}
              className={`flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl bg-slate-900 px-4 py-3 ring-1 ring-slate-800 hover:ring-brand-500 ${
                s.status === 'ANULADA' ? 'opacity-60' : ''
              }`}
            >
              <span className="font-mono text-sm">{s.number}</span>
              <span className="text-sm text-slate-400">{when(s.createdAt)}</span>
              <span className="min-w-0 flex-1 truncate font-semibold">{s.customerName}</span>
              <span className="text-sm text-slate-400">
                {s.units} prendas · {s.byName}
              </span>
              <span className="font-extrabold tabular-nums">
                {s.status === 'ANULADA' ? (
                  <span className="text-red-300">Anulada</span>
                ) : (
                  formatCents(s.totalCents)
                )}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

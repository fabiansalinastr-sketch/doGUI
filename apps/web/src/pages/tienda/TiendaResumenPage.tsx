import { Boxes, PackagePlus, TriangleAlert } from 'lucide-react';
import { formatCents, type InventorySummaryDto } from '@dogui/shared';
import { Link } from 'react-router-dom';
import { ErrorText } from '@/components/ui';
import { useApiGet } from '@/hooks/useApi';
import { ic } from '@/lib/icon';

/** Inicio de la tienda: cuánto hay, cuánto vale y qué se está acabando. */
export function TiendaResumenPage() {
  const s = useApiGet<InventorySummaryDto>('/inventory/summary');
  if (!s.data) {
    return s.error ? <ErrorText>{s.error}</ErrorText> : <p className="text-slate-400">Cargando…</p>;
  }
  const d = s.data;

  if (d.products === 0) {
    return (
      <section className="flex flex-col items-start gap-4 rounded-2xl bg-slate-900 p-6">
        <h2 className="text-2xl font-bold">Empecemos con tu inventario</h2>
        <ol className="list-decimal space-y-1 pl-6 text-lg text-slate-300">
          <li>Crea tus productos con sus tallas y colores.</li>
          <li>Registra la mercadería que tienes en «Entrada de mercadería».</li>
          <li>Imprime las etiquetas con código de barras.</li>
        </ol>
        <Link to="/tienda/productos?nuevo=1" className="btn-primary">
          <Boxes className={ic} aria-hidden /> Crear el primer producto
        </Link>
      </section>
    );
  }

  const cards = [
    { label: 'Productos', value: String(d.products) },
    { label: 'Prendas en stock', value: d.units.toLocaleString('es-EC') },
    { label: 'Valor al costo', value: formatCents(d.valueCostCents) },
    { label: 'Valor a precio de venta', value: formatCents(d.valueSaleCents) },
  ];

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map((c) => (
          <div key={c.label} className="rounded-2xl bg-slate-900 p-4">
            <p className="text-sm font-semibold text-slate-400">{c.label}</p>
            <p className="mt-1 text-2xl font-extrabold tabular-nums">{c.value}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <Link to="/tienda/entrada" className="btn-primary">
          <PackagePlus className={ic} aria-hidden /> Registrar mercadería
        </Link>
        <Link to="/tienda/productos?nuevo=1" className="btn-secondary">
          <Boxes className={ic} aria-hidden /> Nuevo producto
        </Link>
      </div>

      <section className="flex flex-col gap-3 rounded-2xl bg-slate-900 p-5">
        <h2 className="flex items-center gap-2 text-xl font-bold">
          <TriangleAlert className="h-5 w-5 text-amber-400" aria-hidden /> Stock bajo
        </h2>
        {d.lowStock.length === 0 ? (
          <p className="text-slate-400">
            Nada por reponer. Pon un mínimo a cada talla en el producto para recibir el aviso.
          </p>
        ) : (
          <ul className="divide-y divide-slate-800">
            {d.lowStock.map((l) => (
              <li key={l.variantId}>
                <Link
                  to={`/tienda/productos/${l.productId}`}
                  className="flex items-center justify-between gap-3 py-3 hover:text-brand-300"
                >
                  <span className="min-w-0">
                    <span className="font-semibold">{l.productName}</span>{' '}
                    <span className="text-slate-400">{l.label}</span>
                  </span>
                  <span className="shrink-0 font-bold tabular-nums text-amber-300">
                    {l.stock} (mín. {l.minStock})
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

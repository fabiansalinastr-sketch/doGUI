import { Plus, Search, Shirt, TriangleAlert } from 'lucide-react';
import { formatCents, type ProductDto } from '@dogui/shared';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ErrorText, TextInput } from '@/components/ui';
import { useApiGet } from '@/hooks/useApi';
import { ProductForm } from './ProductForm';

/** Productos de la tienda: buscar por nombre, marca o código; crear uno nuevo. */
export function ProductosPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [archived, setArchived] = useState(false);
  const term = q.trim();
  const list = useApiGet<ProductDto[]>(
    `/products?${new URLSearchParams({ ...(term ? { q: term } : {}), ...(archived ? { archivados: '1' } : {}) })}`,
  );
  const creating = params.get('nuevo') === '1';

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="mr-auto text-2xl font-bold">Productos</h2>
        <button
          type="button"
          className="btn-secondary text-base"
          onClick={() => setArchived((a) => !a)}
        >
          {archived ? 'Ver activos' : 'Ver archivados'}
        </button>
        <button type="button" className="btn-primary" onClick={() => setParams({ nuevo: '1' })}>
          <Plus className="h-5 w-5" aria-hidden /> Nuevo producto
        </button>
      </div>
      <label className="relative block">
        <Search
          className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500"
          aria-hidden
        />
        <TextInput
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por nombre, marca o código de barras"
          aria-label="Buscar productos"
          className="pl-12"
        />
      </label>

      <ErrorText>{list.error}</ErrorText>
      {list.data && list.data.length === 0 && (
        <p className="rounded-2xl bg-slate-900 p-6 text-center text-slate-400">
          {term
            ? 'Nada coincide con la búsqueda.'
            : archived
              ? 'No hay productos archivados.'
              : 'Aún no hay productos.'}
        </p>
      )}
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {(list.data ?? []).map((p) => (
          <li key={p.id}>
            <Link
              to={`/tienda/productos/${p.id}`}
              className="flex gap-4 rounded-2xl bg-slate-900 p-3 ring-1 ring-slate-800 hover:ring-brand-500"
            >
              <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-slate-800">
                {p.photoUrl ? (
                  <img
                    src={p.photoUrl}
                    alt=""
                    className="h-full w-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <Shirt className="absolute inset-0 m-auto h-8 w-8 text-slate-600" aria-hidden />
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5">
                <p className="truncate text-lg font-bold">{p.name}</p>
                <p className="truncate text-sm text-slate-400">
                  {[p.brand, p.categoryName, sizesText(p)].filter(Boolean).join(' · ') ||
                    'Sin detalles'}
                </p>
                <p className="flex flex-wrap items-center gap-x-3 font-semibold">
                  <span>{formatCents(p.priceCents)}</span>
                  <span className={p.totalStock === 0 ? 'text-red-300' : 'text-slate-300'}>
                    {p.totalStock} en stock
                  </span>
                  {p.lowStock > 0 && (
                    <span className="flex items-center gap-1 text-amber-300">
                      <TriangleAlert className="h-4 w-4" aria-hidden /> {p.lowStock} por reponer
                    </span>
                  )}
                </p>
              </div>
            </Link>
          </li>
        ))}
      </ul>

      {creating && (
        <ProductForm
          product={null}
          onClose={() => setParams({})}
          onSaved={(p) => navigate(`/tienda/productos/${p.id}`, { replace: true })}
        />
      )}
    </>
  );
}

function sizesText(p: ProductDto): string {
  const parts = [];
  if (p.sizes.length) parts.push(`${p.sizes.length} tallas`);
  if (p.colors.length) parts.push(`${p.colors.length} colores`);
  return parts.join(', ');
}

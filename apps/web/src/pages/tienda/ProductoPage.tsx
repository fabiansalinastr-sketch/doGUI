import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  History,
  Pencil,
  Printer,
  Scale,
  Shirt,
} from 'lucide-react';
import {
  formatCents,
  type KardexDto,
  parseToCents,
  type ProductDto,
  type ProductVariantDto,
  STOCK_MOVE_LABELS,
  variantLabel,
} from '@dogui/shared';
import { type FormEvent, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ErrorText, Field, Modal, TextInput, Toggle } from '@/components/ui';
import { useAction, useApiGet } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';
import { ic } from '@/lib/icon';
import { ProductForm } from './ProductForm';

const when = (iso: string) =>
  new Date(iso).toLocaleString('es-EC', { dateStyle: 'short', timeStyle: 'short' });

/** Detalle del producto: tabla de stock por talla y color, y cada prenda con sus acciones. */
export function ProductoPage() {
  const { id } = useParams<{ id: string }>();
  const p = useApiGet<ProductDto>(`/products/${id}`);
  const action = useAction();
  const [editing, setEditing] = useState(false);
  const [variantEdit, setVariantEdit] = useState<ProductVariantDto | null>(null);
  const [adjusting, setAdjusting] = useState<ProductVariantDto | null>(null);
  const [history, setHistory] = useState<ProductVariantDto | null>(null);

  if (!p.data) {
    return p.error ? <ErrorText>{p.error}</ErrorText> : <p className="text-slate-400">Cargando…</p>;
  }
  const product = p.data;
  const active = product.variants.filter((v) => v.active);
  const inactive = product.variants.filter((v) => !v.active);

  async function toggleArchive() {
    const r = await action.run(() =>
      apiFetch<ProductDto>(`/products/${product.id}/${product.archived ? 'restore' : 'archive'}`, {
        method: 'POST',
      }),
    );
    if (r) p.setData(r);
  }

  return (
    <>
      <Link to="/tienda/productos" className="btn-secondary self-start text-base">
        <ArrowLeft className={ic} aria-hidden /> Productos
      </Link>

      <section className="flex flex-col gap-4 rounded-2xl bg-slate-900 p-5 sm:flex-row">
        <div className="relative h-32 w-32 shrink-0 overflow-hidden rounded-2xl bg-slate-800">
          {product.photoUrl ? (
            <img
              src={product.photoUrl}
              alt=""
              className="h-full w-full object-cover"
              referrerPolicy="no-referrer"
            />
          ) : (
            <Shirt className="absolute inset-0 m-auto h-10 w-10 text-slate-600" aria-hidden />
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="text-2xl font-bold">
            {product.name}
            {product.archived && (
              <span className="ml-2 rounded-full bg-slate-700 px-2 py-0.5 align-middle text-sm">
                Archivado
              </span>
            )}
          </h2>
          <p className="text-slate-400">
            {[product.brand, product.categoryName].filter(Boolean).join(' · ') ||
              'Sin marca ni categoría'}
          </p>
          <p className="text-xl font-extrabold">{formatCents(product.priceCents)}</p>
          <p className="text-slate-300">
            {product.totalStock} prendas en stock
            {product.lowStock > 0 && ` · ${product.lowStock} por reponer`}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-secondary text-base"
              onClick={() => setEditing(true)}
            >
              <Pencil className={ic} aria-hidden /> Editar
            </button>
            <Link
              to={`/tienda/etiquetas?${new URLSearchParams({
                v: active.map((v) => `${v.id}:${Math.max(v.stock, 1)}`).join(','),
              })}`}
              className="btn-secondary text-base"
            >
              <Printer className={ic} aria-hidden /> Etiquetas
            </Link>
            <button
              type="button"
              className="btn-secondary text-base"
              onClick={toggleArchive}
              disabled={action.busy}
            >
              {product.archived ? (
                <>
                  <ArchiveRestore className={ic} aria-hidden /> Restaurar
                </>
              ) : (
                <>
                  <Archive className={ic} aria-hidden /> Archivar
                </>
              )}
            </button>
          </div>
          <ErrorText>{action.error}</ErrorText>
        </div>
      </section>

      <StockMatrix product={product} />

      <section className="flex flex-col gap-2">
        <h3 className="text-xl font-bold">Prendas</h3>
        <div className="overflow-x-auto rounded-2xl bg-slate-900">
          <table className="w-full min-w-[640px] text-left">
            <thead className="text-sm text-slate-400">
              <tr>
                <th className="px-4 py-3">Talla · color</th>
                <th className="px-4 py-3">Código</th>
                <th className="px-4 py-3 text-right">Precio</th>
                <th className="px-4 py-3 text-right">Costo</th>
                <th className="px-4 py-3 text-right">Stock</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {[...active, ...inactive].map((v) => (
                <tr key={v.id} className={v.active ? '' : 'opacity-50'}>
                  <td className="px-4 py-3 font-semibold">
                    {variantLabel(v)}
                    {!v.active && <span className="ml-2 text-sm text-slate-400">(inactiva)</span>}
                  </td>
                  <td className="px-4 py-3 font-mono text-sm">{v.barcode}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatCents(v.priceCents)}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-slate-400">
                    {v.costCents ? formatCents(v.costCents) : '—'}
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-bold tabular-nums ${
                      v.minStock > 0 && v.stock <= v.minStock ? 'text-amber-300' : ''
                    }`}
                  >
                    {v.stock}
                  </td>
                  <td className="px-2 py-2">
                    <div className="flex justify-end gap-1">
                      <IconButton label="Ajustar stock" onClick={() => setAdjusting(v)}>
                        <Scale className="h-5 w-5" aria-hidden />
                      </IconButton>
                      <IconButton label="Historial (kardex)" onClick={() => setHistory(v)}>
                        <History className="h-5 w-5" aria-hidden />
                      </IconButton>
                      <IconButton label="Editar prenda" onClick={() => setVariantEdit(v)}>
                        <Pencil className="h-5 w-5" aria-hidden />
                      </IconButton>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {editing && (
        <ProductForm
          product={product}
          onClose={() => setEditing(false)}
          onSaved={(r) => {
            p.setData(r);
            setEditing(false);
          }}
        />
      )}
      {variantEdit && (
        <VariantModal
          variant={variantEdit}
          productPrice={product.priceCents}
          onClose={() => setVariantEdit(null)}
          onSaved={(r) => {
            p.setData(r);
            setVariantEdit(null);
          }}
        />
      )}
      {adjusting && (
        <AdjustModal
          variant={adjusting}
          onClose={() => setAdjusting(null)}
          onSaved={(r) => {
            p.setData(r);
            setAdjusting(null);
          }}
        />
      )}
      {history && <KardexModal variant={history} onClose={() => setHistory(null)} />}
    </>
  );
}

function IconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick(): void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="btn px-3 text-slate-300 hover:bg-slate-800"
    >
      {children}
    </button>
  );
}

/** Tabla talla × color con el stock de cada combinación, para ver de un vistazo qué falta. */
function StockMatrix({ product }: { product: ProductDto }) {
  const active = product.variants.filter((v) => v.active);
  if (product.sizes.length === 0 || product.colors.length === 0) return null;
  const find = (s: string, c: string) => active.find((v) => v.size === s && v.color === c);
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-xl font-bold">Stock por talla y color</h3>
      <div className="overflow-x-auto rounded-2xl bg-slate-900 p-3">
        <table className="text-center">
          <thead>
            <tr>
              <th className="px-3 py-2 text-left text-sm text-slate-400">Talla</th>
              {product.colors.map((c) => (
                <th key={c} className="px-3 py-2 text-sm font-semibold">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {product.sizes.map((s) => (
              <tr key={s}>
                <th className="px-3 py-2 text-left font-bold">{s}</th>
                {product.colors.map((c) => {
                  const v = find(s, c);
                  const low = v && v.minStock > 0 && v.stock <= v.minStock;
                  return (
                    <td key={c} className="px-1 py-1">
                      <span
                        className={`block min-w-[3.5rem] rounded-lg px-2 py-2 font-bold tabular-nums ${
                          !v
                            ? 'text-slate-600'
                            : v.stock <= 0
                              ? 'bg-red-950/60 text-red-300'
                              : low
                                ? 'bg-amber-950/60 text-amber-300'
                                : 'bg-slate-800'
                        }`}
                      >
                        {v ? v.stock : '—'}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-slate-400">
        Rojo: agotado. Ámbar: llegó a su mínimo. El mínimo se pone al editar cada prenda.
      </p>
    </section>
  );
}

function VariantModal({
  variant,
  productPrice,
  onClose,
  onSaved,
}: {
  variant: ProductVariantDto;
  productPrice: number;
  onClose(): void;
  onSaved(p: ProductDto): void;
}) {
  const action = useAction();
  const [barcode, setBarcode] = useState(variant.barcode);
  const [price, setPrice] = useState(
    variant.ownPriceCents === null
      ? ''
      : (variant.ownPriceCents / 100).toFixed(2).replace('.', ','),
  );
  const [minStock, setMinStock] = useState(String(variant.minStock));
  const [active, setActive] = useState(variant.active);
  const [problem, setProblem] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    const priceCents = price.trim() === '' ? null : parseToCents(price);
    if (price.trim() !== '' && (priceCents === null || priceCents < 0)) {
      setProblem('Escribe un precio válido o déjalo vacío.');
      return;
    }
    setProblem(null);
    const r = await action.run(() =>
      apiFetch<ProductDto>(`/variants/${variant.id}`, {
        method: 'PATCH',
        body: { barcode: barcode.trim(), priceCents, minStock: Number(minStock) || 0, active },
      }),
    );
    if (r) onSaved(r);
  }

  return (
    <Modal open title={`Prenda ${variantLabel(variant)}`} onClose={onClose}>
      <form onSubmit={save} className="flex flex-col gap-4">
        <Field
          label="Código de barras"
          hint="Déjalo así o escanea el código de fábrica de la etiqueta."
        >
          {(id) => (
            <TextInput
              id={id}
              required
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              className="font-mono"
            />
          )}
        </Field>
        <Field
          label="Precio propio (USD)"
          hint={`Vacío = el del producto (${formatCents(productPrice)}). Útil si las tallas grandes cuestan más.`}
        >
          {(id) => (
            <TextInput
              id={id}
              inputMode="decimal"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
            />
          )}
        </Field>
        <Field
          label="Stock mínimo"
          hint="Cuando el stock llegue a este número, aparece en «Stock bajo». 0 = sin aviso."
        >
          {(id) => (
            <TextInput
              id={id}
              type="number"
              min={0}
              value={minStock}
              onChange={(e) => setMinStock(e.target.value)}
            />
          )}
        </Field>
        <div className="flex flex-col gap-1.5">
          <span className="font-semibold">¿Se sigue ofreciendo?</span>
          <Toggle
            checked={active}
            onChange={setActive}
            label="Prenda activa"
            onLabel="Activa"
            offLabel="Inactiva"
          />
        </div>
        <ErrorText>{problem ?? action.error}</ErrorText>
        <button type="submit" className="btn-primary" disabled={action.busy}>
          Guardar
        </button>
      </form>
    </Modal>
  );
}

function AdjustModal({
  variant,
  onClose,
  onSaved,
}: {
  variant: ProductVariantDto;
  onClose(): void;
  onSaved(p: ProductDto): void;
}) {
  const action = useAction();
  const [count, setCount] = useState(String(Math.max(variant.stock, 0)));
  const [note, setNote] = useState('');
  const n = Number(count);
  const diff = Number.isInteger(n) ? n - variant.stock : 0;

  async function save(e: FormEvent) {
    e.preventDefault();
    const r = await action.run(() =>
      apiFetch<ProductDto>('/stock/adjust', {
        method: 'POST',
        body: { variantId: variant.id, newStock: n, note },
      }),
    );
    if (r) onSaved(r);
  }

  return (
    <Modal open title={`Ajustar stock · ${variantLabel(variant)}`} onClose={onClose}>
      <form onSubmit={save} className="flex flex-col gap-4">
        <p className="text-slate-300">
          En el sistema hay <b>{variant.stock}</b>. Escribe cuántas hay de verdad.
        </p>
        <Field label="Stock real">
          {(id) => (
            <TextInput
              id={id}
              type="number"
              min={0}
              required
              value={count}
              onChange={(e) => setCount(e.target.value)}
            />
          )}
        </Field>
        {diff !== 0 && (
          <p className={`font-semibold ${diff > 0 ? 'text-emerald-300' : 'text-amber-300'}`}>
            {diff > 0 ? `Se suman ${diff}` : `Se restan ${-diff}`}
          </p>
        )}
        <Field label="Motivo" hint="Ej.: conteo del mes, prenda dañada, regalo, error de registro.">
          {(id) => (
            <TextInput
              id={id}
              required
              minLength={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
        </Field>
        <ErrorText>{action.error}</ErrorText>
        <button type="submit" className="btn-primary" disabled={action.busy || diff === 0}>
          Guardar ajuste
        </button>
      </form>
    </Modal>
  );
}

function KardexModal({ variant, onClose }: { variant: ProductVariantDto; onClose(): void }) {
  const k = useApiGet<KardexDto>(`/variants/${variant.id}/kardex`);
  return (
    <Modal open title={`Historial · ${variantLabel(variant)}`} onClose={onClose}>
      <ErrorText>{k.error}</ErrorText>
      {k.data && k.data.moves.length === 0 && (
        <p className="text-slate-400">Todavía no hay movimientos.</p>
      )}
      <ul className="divide-y divide-slate-800">
        {(k.data?.moves ?? []).map((m) => (
          <li key={m.id} className="flex items-start justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="font-semibold">
                {STOCK_MOVE_LABELS[m.kind]}{' '}
                <span className={m.quantity > 0 ? 'text-emerald-300' : 'text-amber-300'}>
                  {m.quantity > 0 ? `+${m.quantity}` : m.quantity}
                </span>
                {m.unitCostCents !== null && (
                  <span className="text-slate-400"> a {formatCents(m.unitCostCents)} c/u</span>
                )}
              </p>
              <p className="text-sm text-slate-400">
                {when(m.createdAt)} · {m.byName}
                {m.note && ` · ${m.note}`}
              </p>
            </div>
            <p className="shrink-0 text-right tabular-nums">
              <span className="block font-bold">{m.stockAfter}</span>
              <span className="text-xs text-slate-400">quedan</span>
            </p>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

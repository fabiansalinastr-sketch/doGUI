import { Camera, PackageCheck, Printer, ScanLine, Trash2 } from 'lucide-react';
import { formatCents, parseToCents, type ProductDto, variantLabel } from '@dogui/shared';
import { type FormEvent, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CameraScanner } from '@/components/CameraScanner';
import { ErrorText, Field, TextInput } from '@/components/ui';
import { useAction, useApiGet } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';
import { ic } from '@/lib/icon';
import { normalize } from '@/lib/text';

interface Line {
  variantId: string;
  productName: string;
  label: string;
  quantity: number;
  unitCostCents: number;
}

const money = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');

/**
 * Entrada de mercadería: se escanea el código de cada prenda (un lector USB escribe el código y
 * presiona Enter) o se busca el producto y se llenan las cantidades por talla y color.
 */
export function EntradaPage() {
  const action = useAction();
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<ProductDto | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [note, setNote] = useState('');
  const [scanError, setScanError] = useState<string | null>(null);
  // Qué pasó al tocar «Buscar» cuando no basta con un resultado (varios, o campo vacío).
  const [searchHint, setSearchHint] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const [camera, setCamera] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const [done, setDone] = useState<{ units: number; labels: string } | null>(null);
  // Todo el catálogo de una vez: la lista se filtra al escribir, sin tildes ni mayúsculas.
  const products = useApiGet<ProductDto[]>('/products');
  const term = normalize(q.trim());
  const matches = (products.data ?? []).filter(
    (p) =>
      !term ||
      normalize(`${p.name} ${p.brand ?? ''} ${p.categoryName ?? ''}`).includes(term) ||
      p.variants.some((v) => v.barcode === q.trim()),
  );

  function addLines(add: Line[]) {
    setDone(null);
    setLines((ls) => {
      const out = [...ls];
      for (const l of add) {
        const i = out.findIndex((x) => x.variantId === l.variantId);
        if (i >= 0)
          out[i] = {
            ...out[i]!,
            quantity: out[i]!.quantity + l.quantity,
            unitCostCents: l.unitCostCents,
          };
        else out.push(l);
      }
      return out;
    });
  }

  /**
   * «Buscar», Enter o el lector USB: un código exacto suma 1 de esa prenda; un solo resultado se
   * abre; con varios se muestra la lista para elegir. Siempre responde algo.
   */
  function onSearch(e: FormEvent) {
    e.preventDefault();
    const code = q.trim();
    setScanError(null);
    setSearchHint(null);
    if (!code) {
      setPicked(null);
      setSearchHint('Escribe el nombre del producto o escanea su código, y toca «Buscar».');
      form.current?.querySelector('input')?.focus();
      return;
    }
    if (!products.data) {
      setSearchHint('Cargando los productos… intenta en un momento.');
      return;
    }
    for (const p of products.data ?? []) {
      const v = p.variants.find((x) => x.active && x.barcode === code);
      if (v) {
        addLines([
          {
            variantId: v.id,
            productName: p.name,
            label: variantLabel(v),
            quantity: 1,
            unitCostCents: v.costCents,
          },
        ]);
        setQ('');
        return;
      }
    }
    if (matches.length === 1) {
      setPicked(matches[0]!);
      return;
    }
    // Varios o ninguno: se cierra el producto abierto para que se vea la lista.
    setPicked(null);
    if (matches.length === 0) {
      setScanError('No hay ningún producto ni código así.');
      return;
    }
    setSearchHint(`Encontramos ${matches.length} productos: toca el que vas a ingresar.`);
    window.setTimeout(() => list.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  }

  /** Código leído con la cámara: suma 1 de esa prenda, como el lector USB. */
  function onCameraCode(code: string) {
    setCamera(false);
    setScanError(null);
    setSearchHint(null);
    for (const p of products.data ?? []) {
      const v = p.variants.find((x) => x.active && x.barcode === code);
      if (v) {
        addLines([
          {
            variantId: v.id,
            productName: p.name,
            label: variantLabel(v),
            quantity: 1,
            unitCostCents: v.costCents,
          },
        ]);
        setSearchHint(`Agregado: ${p.name} ${variantLabel(v)}.`);
        return;
      }
    }
    setQ(code);
    setScanError(`El código ${code} no es de ningún producto. Créalo primero en Productos.`);
  }

  async function save() {
    const r = await action.run(() =>
      apiFetch<{ units: number }>('/stock/entries', {
        method: 'POST',
        body: {
          note: note.trim() || null,
          lines: lines.map((l) => ({
            variantId: l.variantId,
            quantity: l.quantity,
            unitCostCents: l.unitCostCents,
          })),
        },
      }),
    );
    if (r) {
      setDone({
        units: r.units,
        labels: lines.map((l) => `${l.variantId}:${l.quantity}`).join(','),
      });
      setLines([]);
      setNote('');
      // El stock que se muestra en la lista ya cambió.
      void products.reload();
    }
  }

  const units = lines.reduce((s, l) => s + l.quantity, 0);
  const total = lines.reduce((s, l) => s + l.quantity * l.unitCostCents, 0);

  return (
    <>
      <h2 className="text-2xl font-bold">Entrada de mercadería</h2>

      {done && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-emerald-950/60 p-4 ring-1 ring-emerald-700">
          <PackageCheck className="h-6 w-6 text-emerald-300" aria-hidden />
          <p className="mr-auto font-semibold">Listo: entraron {done.units} prendas al stock.</p>
          <Link
            to={`/tienda/etiquetas?${new URLSearchParams({ v: done.labels })}`}
            className="btn-secondary text-base"
          >
            <Printer className={ic} aria-hidden /> Imprimir sus etiquetas
          </Link>
        </div>
      )}

      <form ref={form} onSubmit={onSearch} className="flex gap-2">
        <TextInput
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setSearchHint(null);
            setScanError(null);
          }}
          placeholder="Escanea el código o escribe el nombre del producto"
          aria-label="Código o nombre del producto"
          autoFocus
        />
        <button
          type="button"
          onClick={() => setCamera(true)}
          className="btn-secondary shrink-0"
          aria-label="Escanear con la cámara"
        >
          <Camera className="h-5 w-5" aria-hidden />
          <span className="hidden sm:inline">Cámara</span>
        </button>
        <button type="submit" className="btn-primary shrink-0">
          <ScanLine className="h-5 w-5" aria-hidden /> Buscar
        </button>
      </form>
      {camera && <CameraScanner onCode={onCameraCode} onClose={() => setCamera(false)} />}
      <ErrorText>{scanError ?? products.error}</ErrorText>
      {searchHint && (
        <p role="status" className="font-semibold text-brand-300">
          {searchHint}
        </p>
      )}

      {!picked && products.data && (
        <ul ref={list} className="flex max-h-[45vh] flex-col gap-2 overflow-y-auto">
          {matches.length === 0 && (
            <li className="text-slate-400">
              {products.data.length === 0 ? 'Aún no hay productos. ' : 'Nada coincide. '}
              <Link to="/tienda/productos?nuevo=1" className="underline">
                Crea el producto
              </Link>{' '}
              primero.
            </li>
          )}
          {matches.slice(0, 50).map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => {
                  setPicked(p);
                  setSearchHint(null);
                }}
                className="flex w-full items-center justify-between gap-3 rounded-xl bg-slate-900 px-4 py-3 text-left ring-1 ring-slate-800 hover:ring-brand-500"
              >
                <span className="font-semibold">{p.name}</span>
                <span className="text-slate-400">{p.totalStock} en stock</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {picked && (
        <QuantityGrid
          product={picked}
          onCancel={() => setPicked(null)}
          onAdd={(add) => {
            addLines(add);
            setPicked(null);
            setQ('');
          }}
        />
      )}

      <section className="flex flex-col gap-3 rounded-2xl bg-slate-900 p-4">
        <h3 className="text-xl font-bold">Esta entrada</h3>
        {lines.length === 0 ? (
          <p className="text-slate-400">Escanea o busca productos para agregarlos.</p>
        ) : (
          <ul className="divide-y divide-slate-800">
            {lines.map((l) => (
              <li key={l.variantId} className="flex flex-wrap items-center gap-3 py-2">
                <span className="min-w-0 flex-1">
                  <span className="font-semibold">{l.productName}</span>{' '}
                  <span className="text-slate-400">{l.label}</span>
                </span>
                <label className="flex items-center gap-2 text-sm text-slate-400">
                  Cant.
                  <TextInput
                    type="number"
                    min={1}
                    value={l.quantity}
                    className="w-24"
                    onChange={(e) =>
                      setLines((ls) =>
                        ls.map((x) =>
                          x.variantId === l.variantId
                            ? { ...x, quantity: Math.max(1, Number(e.target.value) || 1) }
                            : x,
                        ),
                      )
                    }
                  />
                </label>
                <label className="flex items-center gap-2 text-sm text-slate-400">
                  Costo c/u
                  <TextInput
                    inputMode="decimal"
                    defaultValue={money(l.unitCostCents)}
                    className="w-28"
                    onBlur={(e) => {
                      const c = parseToCents(e.target.value);
                      if (c !== null && c >= 0) {
                        setLines((ls) =>
                          ls.map((x) =>
                            x.variantId === l.variantId ? { ...x, unitCostCents: c } : x,
                          ),
                        );
                      }
                    }}
                  />
                </label>
                <button
                  type="button"
                  aria-label={`Quitar ${l.productName} ${l.label}`}
                  className="btn px-3 text-slate-300 hover:bg-slate-800"
                  onClick={() => setLines((ls) => ls.filter((x) => x.variantId !== l.variantId))}
                >
                  <Trash2 className="h-5 w-5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        <Field label="Nota (opcional)" hint="Ej.: proveedor, número de factura de compra.">
          {(id) => <TextInput id={id} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
        <div className="flex flex-wrap items-center gap-3">
          <p className="mr-auto font-semibold">
            {units} prendas · costo total {formatCents(total)}
          </p>
          <button
            type="button"
            className="btn-primary"
            disabled={lines.length === 0 || action.busy}
            onClick={save}
          >
            {action.busy ? 'Guardando…' : 'Guardar entrada'}
          </button>
        </div>
        <ErrorText>{action.error}</ErrorText>
      </section>
    </>
  );
}

/** Cantidades por talla y color de un producto, con un costo por unidad para todas. */
function QuantityGrid({
  product,
  onAdd,
  onCancel,
}: {
  product: ProductDto;
  onAdd(lines: Line[]): void;
  onCancel(): void;
}) {
  const active = product.variants.filter((v) => v.active);
  const known = active.find((v) => v.costCents > 0)?.costCents ?? 0;
  const [qty, setQty] = useState<Record<string, string>>({});
  const [cost, setCost] = useState(known ? money(known) : '');
  const [problem, setProblem] = useState<string | null>(null);

  function add() {
    const unitCostCents = parseToCents(cost);
    if (unitCostCents === null || unitCostCents < 0) {
      setProblem('Escribe el costo por unidad (lo que pagaste al proveedor).');
      return;
    }
    const out = active
      .map((v) => ({ v, n: Math.floor(Number(qty[v.id] ?? 0)) }))
      .filter(({ n }) => n > 0)
      .map(({ v, n }) => ({
        variantId: v.id,
        productName: product.name,
        label: variantLabel(v),
        quantity: n,
        unitCostCents,
      }));
    if (out.length === 0) {
      setProblem('Escribe al menos una cantidad.');
      return;
    }
    onAdd(out);
  }

  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-slate-900 p-4 ring-1 ring-brand-500/50">
      <h3 className="text-xl font-bold">{product.name}</h3>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {active.map((v) => (
          <label key={v.id} className="flex flex-col gap-1 rounded-xl bg-slate-800/60 p-2">
            <span className="text-sm font-semibold">
              {variantLabel(v)} <span className="text-slate-400">(hay {v.stock})</span>
            </span>
            <TextInput
              type="number"
              min={0}
              inputMode="numeric"
              placeholder="0"
              value={qty[v.id] ?? ''}
              onChange={(e) => setQty({ ...qty, [v.id]: e.target.value })}
            />
          </label>
        ))}
      </div>
      <Field
        label="Costo por unidad (USD)"
        hint="Lo que pagaste por cada prenda. Sirve para el costo promedio y la ganancia."
      >
        {(id) => (
          <TextInput
            id={id}
            inputMode="decimal"
            value={cost}
            onChange={(e) => setCost(e.target.value)}
            className="max-w-xs"
          />
        )}
      </Field>
      <ErrorText>{problem}</ErrorText>
      <div className="flex gap-2">
        <button type="button" className="btn-primary" onClick={add}>
          Agregar a la entrada
        </button>
        <button type="button" className="btn-secondary" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </section>
  );
}

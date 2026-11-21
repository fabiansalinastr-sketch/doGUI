import { ArrowLeft, Printer } from 'lucide-react';
import { formatCents, isValidEan13, type ProductDto, variantLabel } from '@dogui/shared';
import JsBarcode from 'jsbarcode';
import { useEffect, useMemo, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ErrorText } from '@/components/ui';
import { useApiGet } from '@/hooks/useApi';
import { ic } from '@/lib/icon';

const MAX_LABELS = 400;

/**
 * Etiquetas con código de barras para pegar en las prendas: nombre, talla y color, precio y
 * código. Se imprimen en hojas A4 (también sirven para hojas de etiquetas adhesivas).
 * La lista llega en la dirección: ?v=<idVariante>:<cantidad>,…
 */
export function EtiquetasPage() {
  const [params] = useSearchParams();
  const wanted = useMemo(
    () =>
      (params.get('v') ?? '')
        .split(',')
        .map((p) => p.split(':'))
        .filter(([id]) => !!id)
        .map(([id, n]) => ({ id: id!, n: Math.min(Math.max(Number(n) || 1, 1), 100) })),
    [params],
  );
  const products = useApiGet<ProductDto[]>('/products');

  const labels = useMemo(() => {
    const byId = new Map(
      (products.data ?? []).flatMap((p) => p.variants.map((v) => [v.id, { p, v }] as const)),
    );
    const out: { key: string; name: string; label: string; price: number; code: string }[] = [];
    for (const w of wanted) {
      const hit = byId.get(w.id);
      if (!hit) continue;
      for (let i = 0; i < w.n && out.length < MAX_LABELS; i++) {
        out.push({
          key: `${w.id}-${i}`,
          name: hit.p.name,
          label: variantLabel(hit.v),
          price: hit.v.priceCents,
          code: hit.v.barcode,
        });
      }
    }
    return out;
  }, [products.data, wanted]);

  return (
    <div className="label-sheet mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-5">
      <div className="no-print flex flex-wrap items-center gap-3">
        <Link to="/tienda/productos" className="btn-secondary text-base">
          <ArrowLeft className={ic} aria-hidden /> Volver
        </Link>
        <p className="mr-auto text-slate-300">
          {labels.length} etiquetas. Usa papel adhesivo o corta por las líneas.
        </p>
        <button
          type="button"
          className="btn-primary"
          onClick={() => window.print()}
          disabled={labels.length === 0}
        >
          <Printer className={ic} aria-hidden /> Imprimir
        </button>
      </div>
      <ErrorText>{products.error}</ErrorText>
      {products.data && labels.length === 0 && (
        <p className="no-print text-slate-400">No hay prendas para etiquetar.</p>
      )}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 print:grid-cols-4">
        {labels.map((l) => (
          <div
            key={l.key}
            className="price-label flex flex-col items-center gap-0.5 rounded-lg bg-white p-2 text-center text-slate-900"
          >
            <p className="w-full truncate text-sm font-bold leading-tight">{l.name}</p>
            <p className="text-xs leading-tight">{l.label}</p>
            <Barcode code={l.code} />
            <p className="text-base font-extrabold leading-none">{formatCents(l.price)}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function Barcode({ code }: { code: string }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    try {
      JsBarcode(ref.current, code, {
        format: isValidEan13(code) ? 'EAN13' : 'CODE128',
        height: 38,
        width: 1.6,
        fontSize: 12,
        margin: 2,
        background: '#ffffff',
      });
    } catch {
      // Un código que el formato no admite: se muestra solo el texto.
    }
  }, [code]);
  return <svg ref={ref} role="img" aria-label={`Código ${code}`} className="max-w-full" />;
}

import {
  ArrowLeftRight,
  Camera,
  LayoutGrid,
  Lock,
  Minus,
  Percent,
  Plus,
  ScanLine,
  Shirt,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import {
  calculateBill,
  type CashSessionDto,
  formatCents,
  parseToCents,
  type ProductDto,
  type ProductVariantDto,
  type SaleDto,
  type SaleTicketDto,
  variantLabel,
} from '@dogui/shared';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { CameraScanner, type ScanResult } from '@/components/CameraScanner';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { ErrorText, Field, Modal, Select, TextInput } from '@/components/ui';
import { useApiGet } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';
import { ic } from '@/lib/icon';
import { normalize } from '@/lib/text';
import { uuid } from '@/lib/uuid';
import { PaymentModal } from '../caja/PaymentModal';
import { plural } from '../panel/format';
import { DepositFields } from '@/components/DepositFields';
import { depositPayments, EMPTY_DEPOSIT } from '@/lib/deposit';

interface CartLine {
  variant: ProductVariantDto;
  productName: string;
  ivaRateBp: number | null;
  quantity: number;
}

interface Discount {
  type: 'MONTO' | 'PORCENTAJE';
  value: number;
  reason: string;
}

/**
 * Vender en caja: se escanea cada prenda (un lector USB escribe el código y presiona Enter) o se
 * busca por nombre; se cobra con el mismo cobro de siempre y el stock se descuenta solo.
 */
const CATALOG_KEY = 'dogui.venderCatalogo';

/** El código de la variante contiene esos números (escritos a mano, p. ej. los últimos). */
function codeHas(v: ProductVariantDto, digits: string): boolean {
  return v.barcode.includes(digits);
}

export function VenderPage({ seller = false }: { seller?: boolean }) {
  const { me } = useAuth();
  // Vendedor: arma la venta y la manda a caja como ticket (no cobra ni necesita caja abierta).
  const session = useApiGet<CashSessionDto | undefined>(seller ? null : '/cash-sessions/current');
  const tickets = useApiGet<SaleTicketDto[]>('/sale-tickets');
  const sellers = useApiGet<{ id: string; name: string }[]>(seller ? null : '/sellers');
  const [ticket, setTicket] = useState<SaleTicketDto | null>(null);
  const [sellerId, setSellerId] = useState('');
  const [sent, setSent] = useState<SaleTicketDto | null>(null);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    const t = window.setInterval(() => void tickets.reload(), 15_000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const products = useApiGet<ProductDto[]>('/products');
  const [q, setQ] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [discount, setDiscount] = useState<Discount | null>(null);
  const [choosing, setChoosing] = useState<ProductDto | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [camera, setCamera] = useState(false);
  // Catálogo con fotos para tocar las prendas (sin lector ni nombres). Se recuerda en el equipo.
  const [catalog, setCatalog] = useState(() => localStorage.getItem(CATALOG_KEY) === '1');
  const [category, setCategory] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [discountOpen, setDiscountOpen] = useState(false);
  // Un id por venta: si se corta la conexión y se reintenta, no se cobra dos veces.
  const [clientId, setClientId] = useState(uuid);
  const owner = me?.user.role === 'DUENO';
  // Cambio de talla o color: ?cambio=<venta> (lo devuelto vale como crédito).
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const cambioId = params.get('cambio');
  // Apartado: ?apartado=1 (se separan las prendas con un abono).
  const apartado = !cambioId && params.get('apartado') === '1';
  const [reserving, setReserving] = useState(false);
  const orig = useApiGet<SaleDto>(cambioId ? `/sales/${cambioId}` : null);
  const [returns, setReturns] = useState<Record<string, number>>({});
  const [exchanging, setExchanging] = useState(false);
  const [exchangeError, setExchangeError] = useState<string | null>(null);
  const exchangeSale = cambioId ? orig.data : null;
  /** Crédito por lo devuelto: lo que se pagó (con el descuento de esa venta). */
  const credit = useMemo(() => {
    const o = orig.data;
    if (!cambioId || !o) return 0;
    const gross = o.items.reduce((sum, i) => sum + i.unitPriceCents * (returns[i.id] ?? 0), 0);
    return o.grossCents > 0
      ? Math.round((gross * (o.grossCents - o.discountCents)) / o.grossCents)
      : gross;
  }, [cambioId, orig.data, returns]);

  const term = normalize(q.trim());
  // Números del código escritos a mano (etiqueta que la cámara no lee): basta con los últimos.
  const digits = /^\d{4,}$/.test(term) ? term : null;
  const matches = useMemo(
    () =>
      term
        ? (products.data ?? []).filter(
            (p) =>
              normalize(`${p.name} ${p.brand ?? ''} ${p.categoryName ?? ''}`).includes(term) ||
              (digits !== null && p.variants.some((v) => v.active && codeHas(v, digits))),
          )
        : [],
    [products.data, term, digits],
  );
  /** Prendas del catálogo: con stock primero, de la categoría elegida. */
  const categories = useMemo(() => {
    const names = new Set<string>();
    for (const p of products.data ?? []) if (p.categoryName) names.add(p.categoryName);
    return [...names].sort((a, b) => a.localeCompare(b, 'es'));
  }, [products.data]);
  const catalogItems = useMemo(
    () =>
      (products.data ?? [])
        .filter((p) => category === null || p.categoryName === category)
        .sort((a, b) => Number(b.totalStock > 0) - Number(a.totalStock > 0)),
    [products.data, category],
  );

  const totals = useMemo(() => {
    if (!me) return null;
    try {
      return calculateBill(
        cart.map((l) => ({
          unitPriceCents: l.variant.priceCents,
          quantity: l.quantity,
          ivaRateBp: l.ivaRateBp,
        })),
        {
          ivaRateBp: me.restaurant.ivaRateBp,
          pricesIncludeIva: me.restaurant.pricesIncludeIva,
          serviceEnabled: false,
          serviceRateBp: 0,
        },
        cambioId
          ? credit > 0
            ? { type: 'MONTO', value: credit, reason: 'Cambio' }
            : null
          : discount,
      );
    } catch {
      return null;
    }
  }, [cart, discount, me, cambioId, credit]);
  const newGross = cart.reduce((sum, l) => sum + l.variant.priceCents * l.quantity, 0);
  const shortBy = cambioId ? Math.max(0, credit - newGross) : 0;

  /** Suma una unidad. Devuelve el problema (sin stock) o null si se agregó. */
  function add(p: ProductDto, v: ProductVariantDto): string | null {
    setProblem(null);
    const inCart = cart.find((l) => l.variant.id === v.id)?.quantity ?? 0;
    if (inCart + 1 > v.stock) {
      const msg = `No hay más de ${p.name} ${variantLabel(v)}: quedan ${Math.max(v.stock, 0)}.`;
      setProblem(msg);
      return msg;
    }
    setCart((c) =>
      inCart
        ? c.map((l) => (l.variant.id === v.id ? { ...l, quantity: l.quantity + 1 } : l))
        : [...c, { variant: v, productName: p.name, ivaRateBp: p.ivaRateBp, quantity: 1 }],
    );
    setQ('');
    setChoosing(null);
    // El cursor vuelve al buscador: la siguiente prenda se escanea sin tocar la pantalla.
    // Desde el catálogo no: en el celular abriría el teclado encima de las prendas.
    if (!catalog) document.getElementById('vender-scan')?.focus();
    return null;
  }

  /** Enter: código exacto → suma 1; un solo producto → elegir talla y color. */
  function onScan(e: FormEvent) {
    e.preventDefault();
    const code = q.trim();
    if (!code) {
      setProblem('Escanea la prenda (o toca «Cámara») o escribe su nombre.');
      document.getElementById('vender-scan')?.focus();
      return;
    }
    for (const p of products.data ?? []) {
      const v = p.variants.find((x) => x.active && x.barcode === code);
      if (v) {
        add(p, v);
        return;
      }
    }
    if (matches.length === 1) return pick(matches[0]!);
    setProblem(
      matches.length
        ? `Hay ${matches.length} prendas así: toca la que se lleva en la lista.`
        : 'No hay ninguna prenda con ese código o nombre.',
    );
  }

  /**
   * Código leído con la cámara (queda abierta para la siguiente prenda): solo vale el código
   * exacto de una prenda. Devuelve qué pasó, para mostrarlo sobre la cámara.
   */
  function onCameraCode(code: string): ScanResult {
    for (const p of products.data ?? []) {
      const v = p.variants.find((x) => x.active && x.barcode === code);
      if (v) {
        const err = add(p, v);
        return err ? { ok: false, text: err } : { ok: true, text: `${p.name} ${variantLabel(v)}` };
      }
    }
    const msg = `El código ${code} no es de ninguna prenda activa.`;
    setProblem(msg);
    return { ok: false, text: msg };
  }

  function pick(p: ProductDto) {
    let sellable = p.variants.filter((v) => v.active && v.stock > 0);
    // Buscada por los números de su código: si coincide una sola talla y color, va directo.
    if (digits) {
      const byCode = sellable.filter((v) => codeHas(v, digits));
      if (byCode.length > 0) sellable = byCode;
    }
    if (sellable.length === 1) {
      add(p, sellable[0]!);
      return;
    }
    setChoosing(p);
  }

  function setQty(id: string, n: number) {
    setCart((c) =>
      c
        .map((l) =>
          l.variant.id === id ? { ...l, quantity: Math.min(Math.max(n, 0), l.variant.stock) } : l,
        )
        .filter((l) => l.quantity > 0),
    );
  }

  function reset() {
    setCart([]);
    setDiscount(null);
    setClientId(uuid());
    setTicket(null);
    setSellerId('');
    void products.reload();
    void tickets.reload();
  }

  /** Caja: carga el ticket de un vendedor en la venta (con los precios y stock de hoy). */
  function loadTicket(t: SaleTicketDto) {
    const lines: CartLine[] = [];
    for (const i of t.items) {
      const p = products.data?.find((x) => x.variants.some((v) => v.id === i.variantId));
      const v = p?.variants.find((x) => x.id === i.variantId);
      if (!p || !v) continue;
      lines.push({ variant: v, productName: p.name, ivaRateBp: p.ivaRateBp, quantity: i.quantity });
    }
    setCart(lines);
    setTicket(t);
    setSellerId('');
    setDiscount(null);
    setProblem(
      lines.length < t.items.length ? 'Alguna prenda del ticket ya no está disponible.' : null,
    );
  }

  /** Vendedor: manda la venta a caja. */
  async function sendTicket() {
    setSending(true);
    setProblem(null);
    try {
      const t = await apiFetch<SaleTicketDto>('/sale-tickets', {
        method: 'POST',
        body: {
          clientId,
          items: cart.map((l) => ({ variantId: l.variant.id, quantity: l.quantity })),
        },
      });
      setSent(t);
      reset();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setSending(false);
    }
  }

  async function cancelTicket(t: SaleTicketDto) {
    if (!window.confirm(`¿Anular el ticket #${t.number}?`)) return;
    try {
      await apiFetch(`/sale-tickets/${t.id}/cancel`, { method: 'POST' });
      await tickets.reload();
    } catch (e) {
      setProblem((e as Error).message);
    }
  }

  function exchangeBody(extra: { customer: unknown; payments: unknown[] }) {
    return {
      clientId,
      returns: Object.entries(returns)
        .filter(([, q]) => q > 0)
        .map(([saleItemId, quantity]) => ({ saleItemId, quantity })),
      items: cart.map((l) => ({ variantId: l.variant.id, quantity: l.quantity })),
      ...extra,
    };
  }

  /** Cambio sin diferencia: se registra sin cobro, con el mismo cliente de la venta. */
  async function exchangeEven() {
    if (!exchangeSale) return;
    setExchanging(true);
    setExchangeError(null);
    const c = exchangeSale.customer;
    try {
      const r = await apiFetch<{ sale: SaleDto }>(`/sales/${exchangeSale.id}/exchange`, {
        method: 'POST',
        body: exchangeBody({
          customer:
            c.idType === 'CONSUMIDOR_FINAL'
              ? { idType: 'CONSUMIDOR_FINAL', name: c.aNombreDe }
              : { idType: c.idType, idNumber: c.idNumber, name: c.name, email: c.email },
          payments: [],
        }),
      });
      navigate(`/tienda/venta/${r.sale.id}`);
    } catch (e) {
      setExchangeError((e as Error).message);
    } finally {
      setExchanging(false);
    }
  }

  if (!seller && session.loading && !session.data) {
    return <p className="text-slate-400">Cargando…</p>;
  }
  if (!seller && !session.data) {
    return (
      <section className="flex flex-col items-start gap-3 rounded-2xl bg-slate-900 p-6">
        <h2 className="flex items-center gap-2 text-2xl font-bold">
          <Lock className="h-6 w-6 text-amber-400" aria-hidden /> La caja está cerrada
        </h2>
        <p className="text-slate-300">
          Ábrela con el efectivo inicial del cajón para empezar a vender.
        </p>
        <Link to="/caja/apertura" className="btn-primary">
          Abrir caja
        </Link>
      </section>
    );
  }

  const units = cart.reduce((s, l) => s + l.quantity, 0);

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="mr-auto text-2xl font-bold">
          {exchangeSale
            ? `Cambio de la venta ${exchangeSale.number}`
            : apartado
              ? 'Nuevo apartado'
              : 'Vender'}
        </h2>
        {exchangeSale && (
          <Link to={`/tienda/venta/${exchangeSale.id}`} className="btn-secondary text-base">
            Cancelar cambio
          </Link>
        )}
        {!seller && session.data && (
          <>
            <span className="text-sm text-slate-400">
              Caja abierta por {session.data.openedByName}
            </span>
            <Link to="/caja/cierre" className="btn-secondary text-base">
              Cerrar caja
            </Link>
          </>
        )}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex flex-col gap-3">
          {seller && sent && (
            <section className="flex flex-col items-center gap-1 rounded-2xl bg-emerald-950/60 p-5 text-center ring-1 ring-emerald-700">
              <p className="text-lg">Ticket enviado a caja</p>
              <p className="text-5xl font-extrabold">#{sent.number}</p>
              <p className="text-emerald-100">
                {formatCents(sent.totalCents)} · dile al cliente que pase a caja con este número.
              </p>
              <button
                type="button"
                className="btn-secondary mt-2 text-base"
                onClick={() => setSent(null)}
              >
                Listo
              </button>
            </section>
          )}
          {!cambioId && !apartado && (tickets.data ?? []).length > 0 && (
            <section className="flex flex-col gap-2 rounded-2xl bg-slate-900 p-4 ring-1 ring-violet-800">
              <h3 className="text-xl font-bold">
                {seller ? 'Mis tickets' : 'Tickets de vendedores'}
              </h3>
              <ul className="divide-y divide-slate-800">
                {(tickets.data ?? []).map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-2 py-2">
                    <span className="text-lg font-extrabold">#{t.number}</span>
                    <span className="min-w-0 flex-1">
                      <span className="font-semibold">
                        {seller
                          ? t.status === 'ABIERTO'
                            ? 'En caja'
                            : t.status === 'COBRADO'
                              ? 'Cobrado'
                              : 'Anulado'
                          : t.sellerName}
                      </span>
                      {t.customerName && (
                        <span className="text-slate-400"> · {t.customerName}</span>
                      )}
                      <span className="block text-sm text-slate-400">
                        {plural(
                          t.items.reduce((n, i) => n + i.quantity, 0),
                          'prenda',
                          'prendas',
                        )}{' '}
                        · {formatCents(t.totalCents)}
                      </span>
                    </span>
                    {!seller && (
                      <button
                        type="button"
                        className="btn-secondary text-base"
                        disabled={ticket?.id === t.id}
                        onClick={() => loadTicket(t)}
                      >
                        {ticket?.id === t.id ? 'En la venta' : 'Cobrar'}
                      </button>
                    )}
                    {t.status === 'ABIERTO' && (
                      <button
                        type="button"
                        className="btn-secondary px-3 text-base text-red-300"
                        onClick={() => void cancelTicket(t)}
                      >
                        Anular
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {cambioId && (
            <section className="flex flex-col gap-2 rounded-2xl bg-slate-900 p-4 ring-1 ring-sky-800">
              <h3 className="flex items-center gap-2 text-xl font-bold">
                <ArrowLeftRight className="h-5 w-5" aria-hidden /> ¿Qué devuelve el cliente?
              </h3>
              <ErrorText>{orig.error}</ErrorText>
              {exchangeSale?.status === 'ANULADA' && (
                <p className="text-red-300">Esta venta está anulada: no admite cambios.</p>
              )}
              <ul className="divide-y divide-slate-800">
                {exchangeSale?.items
                  .filter((i) => i.variantId && i.quantity > i.returnedQty)
                  .map((i) => {
                    const max = i.quantity - i.returnedQty;
                    const n = returns[i.id] ?? 0;
                    return (
                      <li key={i.id} className="flex flex-wrap items-center gap-2 py-2">
                        <span className="min-w-0 flex-1">
                          <span className="font-semibold">{i.productName}</span>{' '}
                          <span className="text-slate-400">{i.variantLabel}</span>
                          <span className="block text-sm text-slate-400">
                            {formatCents(i.unitPriceCents)} c/u · puede devolver {max}
                          </span>
                        </span>
                        <button
                          type="button"
                          className="btn-secondary min-h-11 min-w-11 px-2"
                          aria-label={`Devolver uno menos de ${i.productName}`}
                          disabled={n === 0}
                          onClick={() => setReturns((r) => ({ ...r, [i.id]: n - 1 }))}
                        >
                          <Minus className="h-4 w-4" aria-hidden />
                        </button>
                        <span className="w-8 text-center font-bold tabular-nums">{n}</span>
                        <button
                          type="button"
                          className="btn-secondary min-h-11 min-w-11 px-2"
                          aria-label={`Devolver uno más de ${i.productName}`}
                          disabled={n >= max}
                          onClick={() => setReturns((r) => ({ ...r, [i.id]: n + 1 }))}
                        >
                          <Plus className="h-4 w-4" aria-hidden />
                        </button>
                      </li>
                    );
                  })}
              </ul>
              <p className="text-slate-300">
                Crédito por lo devuelto: <strong>{formatCents(credit)}</strong>. Ahora escanea lo
                que se lleva.
              </p>
            </section>
          )}
          <form onSubmit={onScan} className="flex gap-2">
            <TextInput
              id="vender-scan"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setProblem(null);
              }}
              placeholder="Código o nombre"
              aria-label="Código, nombre o números del código de la prenda"
              autoFocus
            />
            <button
              type="button"
              onClick={() => {
                setProblem(null);
                setCamera(true);
              }}
              className="btn-secondary shrink-0"
              aria-label="Escanear con la cámara"
            >
              <Camera className="h-5 w-5" aria-hidden />
              <span className="hidden sm:inline">Cámara</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const next = !catalog;
                setCatalog(next);
                localStorage.setItem(CATALOG_KEY, next ? '1' : '0');
              }}
              className={`${catalog ? 'btn-primary' : 'btn-secondary'} shrink-0`}
              aria-pressed={catalog}
              aria-label="Catálogo con fotos"
            >
              <LayoutGrid className="h-5 w-5" aria-hidden />
              <span className="hidden sm:inline">Catálogo</span>
            </button>
            <button type="submit" className="btn-secondary shrink-0">
              <ScanLine className="h-5 w-5" aria-hidden />
              <span className="hidden sm:inline">Agregar</span>
            </button>
          </form>
          {camera && (
            <CameraScanner continuous onCode={onCameraCode} onClose={() => setCamera(false)} />
          )}
          <ErrorText>{problem ?? products.error}</ErrorText>

          {choosing && (
            <section className="flex flex-col gap-3 rounded-2xl bg-slate-900 p-4 ring-1 ring-brand-500/50">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xl font-bold">{choosing.name}: elige talla y color</h3>
                <button
                  type="button"
                  className="btn-secondary text-base"
                  onClick={() => setChoosing(null)}
                >
                  Cancelar
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {choosing.variants
                  .filter((v) => v.active)
                  .map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      disabled={v.stock <= 0}
                      onClick={() => add(choosing, v)}
                      className="flex flex-col items-start rounded-xl bg-slate-800 px-4 py-2 text-left font-semibold hover:bg-slate-700 disabled:opacity-40"
                    >
                      {variantLabel(v)}
                      <span className="text-sm font-normal text-slate-400">
                        {v.stock > 0
                          ? `${v.stock} disp. · ${formatCents(v.priceCents)}`
                          : 'Agotada'}
                      </span>
                    </button>
                  ))}
              </div>
            </section>
          )}

          {!choosing && matches.length > 0 && (
            <ul className="flex max-h-[40vh] flex-col gap-2 overflow-y-auto">
              {matches.slice(0, 30).map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => pick(p)}
                    disabled={p.totalStock === 0}
                    className="flex w-full items-center justify-between gap-3 rounded-xl bg-slate-900 px-4 py-3 text-left ring-1 ring-slate-800 hover:ring-brand-500 disabled:opacity-50"
                  >
                    <span className="min-w-0">
                      <span className="block font-semibold">{p.name}</span>
                      {digits && (
                        <span className="block text-sm text-slate-400">
                          {p.variants
                            .filter((v) => v.active && codeHas(v, digits))
                            .map((v) => `${variantLabel(v)} · ${v.barcode}`)
                            .join(' · ')}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-slate-400">
                      {formatCents(p.priceCents)} ·{' '}
                      {p.totalStock > 0 ? `${p.totalStock} disp.` : 'Agotado'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {catalog && !choosing && !term && (
            <section aria-label="Catálogo" className="flex flex-col gap-3">
              {categories.length > 0 && (
                <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
                  {[null, ...categories].map((c) => (
                    <button
                      key={c ?? 'todas'}
                      type="button"
                      aria-pressed={category === c}
                      onClick={() => setCategory(c)}
                      className={`min-h-touch shrink-0 rounded-full px-4 text-base font-semibold ${
                        category === c
                          ? 'bg-brand-500 text-white'
                          : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                      }`}
                    >
                      {c ?? 'Todas'}
                    </button>
                  ))}
                </div>
              )}
              {catalogItems.length === 0 ? (
                <p className="text-slate-400">No hay prendas en esta categoría.</p>
              ) : (
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                  {catalogItems.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => pick(p)}
                        disabled={p.totalStock === 0}
                        className="flex w-full flex-col overflow-hidden rounded-2xl bg-slate-900 text-left ring-1 ring-slate-800 transition-shadow hover:ring-brand-500 active:scale-[0.98] disabled:opacity-50"
                      >
                        <span className="relative block aspect-square w-full bg-slate-800">
                          {p.photoUrl ? (
                            <img
                              src={p.photoUrl}
                              alt=""
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <Shirt
                              className="absolute inset-0 m-auto h-10 w-10 text-slate-600"
                              aria-hidden
                            />
                          )}
                        </span>
                        <span className="flex flex-col gap-0.5 p-2.5">
                          <span className="line-clamp-2 font-semibold leading-snug">{p.name}</span>
                          <span className="text-sm text-slate-400">
                            {formatCents(p.priceCents)} ·{' '}
                            {p.totalStock > 0 ? `${p.totalStock} disp.` : 'Agotado'}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>

        <section className="flex flex-col gap-3 rounded-2xl bg-slate-900 p-4 lg:sticky lg:top-[130px] lg:self-start">
          <h3 className="flex items-center gap-2 text-xl font-bold">
            <ShoppingCart className="h-5 w-5" aria-hidden /> {cambioId ? 'Se lleva' : 'Venta'}
            {units > 0 && (
              <span className="text-base font-normal text-slate-400">
                · {plural(units, 'prenda', 'prendas')}
              </span>
            )}
          </h3>
          {cart.length === 0 ? (
            <p className="text-slate-400">Escanea las prendas para agregarlas.</p>
          ) : (
            <ul className="divide-y divide-slate-800">
              {cart.map((l) => (
                <li key={l.variant.id} className="flex flex-col gap-1 py-2">
                  <div className="flex justify-between gap-2">
                    <span className="min-w-0">
                      <span className="font-semibold">{l.productName}</span>{' '}
                      <span className="text-slate-400">{variantLabel(l.variant)}</span>
                    </span>
                    <span className="shrink-0 font-bold tabular-nums">
                      {formatCents(l.variant.priceCents * l.quantity)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className="btn-secondary min-h-11 min-w-11 px-2"
                      aria-label={`Quitar uno de ${l.productName}`}
                      onClick={() => setQty(l.variant.id, l.quantity - 1)}
                    >
                      <Minus className="h-4 w-4" aria-hidden />
                    </button>
                    <span className="w-8 text-center font-bold tabular-nums">{l.quantity}</span>
                    <button
                      type="button"
                      className="btn-secondary min-h-11 min-w-11 px-2"
                      aria-label={`Agregar uno de ${l.productName}`}
                      disabled={l.quantity >= l.variant.stock}
                      onClick={() => setQty(l.variant.id, l.quantity + 1)}
                    >
                      <Plus className="h-4 w-4" aria-hidden />
                    </button>
                    <span className="text-sm text-slate-400">
                      a {formatCents(l.variant.priceCents)}
                    </span>
                    <button
                      type="button"
                      className="ml-auto flex h-11 w-11 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800"
                      aria-label={`Quitar ${l.productName}`}
                      onClick={() => setQty(l.variant.id, 0)}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {totals && cart.length > 0 && (
            <div className="flex flex-col gap-1 border-t border-slate-800 pt-3 tabular-nums">
              {totals.discountCents > 0 && (
                <Row
                  label={cambioId ? 'Crédito por lo devuelto' : `Descuento (${discount?.reason})`}
                  cents={-totals.discountCents}
                />
              )}
              <Row label="Subtotal sin IVA" cents={totals.baseCents} />
              <Row label="IVA" cents={totals.ivaCents} />
              <div className="flex justify-between text-2xl font-extrabold">
                <span>Total</span>
                <span>{formatCents(totals.totalCents)}</span>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {owner && !seller && !cambioId && !apartado && cart.length > 0 && (
              <button
                type="button"
                className="btn-secondary text-base"
                onClick={() => setDiscountOpen(true)}
              >
                <Percent className={ic} aria-hidden />{' '}
                {discount ? 'Cambiar descuento' : 'Descuento'}
              </button>
            )}
            {cart.length > 0 && (
              <button type="button" className="btn-secondary text-base" onClick={reset}>
                Vaciar
              </button>
            )}
          </div>
          {cambioId && shortBy > 0 && (
            <p className="rounded-xl bg-amber-500/15 px-3 py-2 font-semibold text-amber-200">
              Lo que se lleva vale menos que lo devuelto: faltan {formatCents(shortBy)}. Agrega otra
              prenda (para devolver dinero, el dueño anula la venta).
            </p>
          )}
          <ErrorText>{exchangeError}</ErrorText>
          {!seller && !cambioId && !apartado && ticket && (
            <p className="flex items-center justify-between gap-2 rounded-xl bg-violet-950/60 px-3 py-2 text-violet-100">
              <span>
                Ticket #{ticket.number} de <strong>{ticket.sellerName}</strong>
              </span>
              <button type="button" className="underline" onClick={reset}>
                Soltar
              </button>
            </p>
          )}
          {!seller && !cambioId && !apartado && !ticket && (sellers.data ?? []).length > 0 && (
            <label className="flex items-center gap-2 text-slate-300">
              <span className="shrink-0">Atendió</span>
              <Select value={sellerId} onChange={(e) => setSellerId(e.target.value)}>
                <option value="">Caja (sin vendedor)</option>
                {(sellers.data ?? []).map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </Select>
            </label>
          )}
          {seller ? (
            <button
              type="button"
              className="btn-primary h-14 text-xl"
              disabled={cart.length === 0 || !totals || sending}
              onClick={() => void sendTicket()}
            >
              {totals && cart.length > 0
                ? `Enviar a caja · ${formatCents(totals.totalCents)}`
                : 'Enviar a caja'}
            </button>
          ) : apartado ? (
            <button
              type="button"
              className="btn-primary h-14 text-xl"
              disabled={cart.length === 0 || !totals}
              onClick={() => setReserving(true)}
            >
              {totals && cart.length > 0
                ? `Apartar (total ${formatCents(totals.totalCents)})`
                : 'Apartar'}
            </button>
          ) : cambioId ? (
            <button
              type="button"
              className="btn-primary h-14 text-xl"
              disabled={cart.length === 0 || !totals || credit === 0 || shortBy > 0 || exchanging}
              onClick={() =>
                totals && totals.totalCents === 0 ? void exchangeEven() : setPaying(true)
              }
            >
              {!totals || cart.length === 0 || credit === 0
                ? 'Registrar cambio'
                : totals.totalCents === 0
                  ? 'Registrar cambio (sin diferencia)'
                  : `Cobrar diferencia ${formatCents(totals.totalCents)}`}
            </button>
          ) : (
            <button
              type="button"
              className="btn-primary h-14 text-xl"
              disabled={cart.length === 0 || !totals}
              onClick={() => setPaying(true)}
            >
              {totals && cart.length > 0 ? `Cobrar ${formatCents(totals.totalCents)}` : 'Cobrar'}
            </button>
          )}
        </section>
      </div>

      {paying && totals && me && (
        <PaymentModal
          totalCents={totals.totalCents}
          title={`Cobrar ${formatCents(totals.totalCents)}`}
          limitCents={me.restaurant.consumidorFinalLimitCents}
          submit={async (body) => {
            const r = exchangeSale
              ? await apiFetch<{ sale: SaleDto; changeCents: number }>(
                  `/sales/${exchangeSale.id}/exchange`,
                  { method: 'POST', body: exchangeBody(body) },
                )
              : await apiFetch<{ sale: SaleDto; changeCents: number }>('/sales', {
                  method: 'POST',
                  body: {
                    clientId,
                    items: cart.map((l) => ({ variantId: l.variant.id, quantity: l.quantity })),
                    discount,
                    ticketId: ticket?.id ?? null,
                    sellerId: ticket ? null : sellerId || null,
                    ...body,
                  },
                });
            return {
              changeCents: r.changeCents,
              number: r.sale.number,
              printPath: `/tienda/venta/${r.sale.id}`,
            };
          }}
          onClose={() => setPaying(false)}
          onPaid={() => {
            if (exchangeSale) navigate('/tienda/ventas');
            reset();
          }}
        />
      )}
      {reserving && totals && (
        <ReserveModal
          clientId={clientId}
          totalCents={totals.totalCents}
          items={cart.map((l) => ({ variantId: l.variant.id, quantity: l.quantity }))}
          onClose={() => setReserving(false)}
          onDone={() => navigate('/tienda/apartados')}
        />
      )}
      {discountOpen && totals && (
        <DiscountModal
          current={discount}
          grossCents={totals.grossCents}
          onClose={() => setDiscountOpen(false)}
          onSave={(d) => {
            setDiscount(d);
            setDiscountOpen(false);
          }}
        />
      )}
    </>
  );
}

function Row({ label, cents }: { label: string; cents: number }) {
  return (
    <div className="flex justify-between text-slate-300">
      <span>{label}</span>
      <span>{formatCents(cents)}</span>
    </div>
  );
}

function DiscountModal({
  current,
  grossCents,
  onClose,
  onSave,
}: {
  current: Discount | null;
  grossCents: number;
  onClose(): void;
  onSave(d: Discount | null): void;
}) {
  const [type, setType] = useState<Discount['type']>(current?.type ?? 'PORCENTAJE');
  const [value, setValue] = useState(
    current
      ? current.type === 'PORCENTAJE'
        ? String(current.value / 100)
        : (current.value / 100).toFixed(2).replace('.', ',')
      : '',
  );
  const [reason, setReason] = useState(current?.reason ?? '');
  const [problem, setProblem] = useState<string | null>(null);

  function save(e: FormEvent) {
    e.preventDefault();
    const n =
      type === 'PORCENTAJE'
        ? Math.round(Number(value.replace(',', '.')) * 100)
        : parseToCents(value);
    if (!n || n <= 0 || (type === 'PORCENTAJE' ? n > 10_000 : n > grossCents)) {
      setProblem('Escribe un descuento válido (no mayor que la venta).');
      return;
    }
    if (reason.trim().length < 3) {
      setProblem('Escribe el motivo del descuento.');
      return;
    }
    onSave({ type, value: n, reason: reason.trim() });
  }

  return (
    <Modal open title="Descuento" onClose={onClose}>
      <form onSubmit={save} className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Tipo">
            {(id) => (
              <Select
                id={id}
                value={type}
                onChange={(e) => setType(e.target.value as Discount['type'])}
              >
                <option value="PORCENTAJE">Porcentaje (%)</option>
                <option value="MONTO">Monto (USD)</option>
              </Select>
            )}
          </Field>
          <Field label={type === 'PORCENTAJE' ? 'Porcentaje' : 'Monto'}>
            {(id) => (
              <TextInput
                id={id}
                inputMode="decimal"
                required
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            )}
          </Field>
        </div>
        <Field label="Motivo" hint="Ej.: cliente frecuente, prenda con detalle, liquidación.">
          {(id) => (
            <TextInput
              id={id}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
        <ErrorText>{problem}</ErrorText>
        <div className="flex gap-2">
          <button type="submit" className="btn-primary flex-1">
            Aplicar
          </button>
          {current && (
            <button type="button" className="btn-secondary" onClick={() => onSave(null)}>
              Quitar
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}

/** Datos del apartado: cliente, fecha límite y abono inicial. */
function ReserveModal({
  clientId,
  totalCents,
  items,
  onClose,
  onDone,
}: {
  clientId: string;
  totalCents: number;
  items: { variantId: string; quantity: number }[];
  onClose(): void;
  onDone(): void;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [due, setDue] = useState('');
  const [deposit, setDeposit] = useState(EMPTY_DEPOSIT);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const d = depositPayments(deposit);
    if ('error' in d) return setProblem(d.error);
    if (d.amount >= totalCents) {
      return setProblem('El abono cubre todo: mejor haz una venta normal.');
    }
    setBusy(true);
    setProblem(null);
    try {
      await apiFetch('/layaways', {
        method: 'POST',
        body: {
          clientId,
          customerName: name,
          phone: phone.trim() || null,
          dueDate: due || null,
          items,
          payments: d.payments,
        },
      });
      onDone();
    } catch (err) {
      setProblem((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open title={`Apartar · total ${formatCents(totalCents)}`} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-slate-300">
          Las prendas quedan separadas (salen del stock disponible) hasta que el cliente pague el
          saldo o se cancele el apartado.
        </p>
        <Field label="Nombre del cliente">
          {(id) => (
            <TextInput
              id={id}
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Celular (opcional)">
            {(id) => (
              <TextInput
                id={id}
                inputMode="tel"
                placeholder="0991234567"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            )}
          </Field>
          <Field label="Retira hasta (opcional)">
            {(id) => (
              <TextInput id={id} type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            )}
          </Field>
        </div>
        <DepositFields value={deposit} onChange={setDeposit} optional />
        <ErrorText>{problem}</ErrorText>
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? 'Guardando…' : 'Guardar apartado'}
        </button>
      </form>
    </Modal>
  );
}

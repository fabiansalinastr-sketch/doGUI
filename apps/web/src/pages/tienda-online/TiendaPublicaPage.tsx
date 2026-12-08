import {
  ArrowLeft,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  MessageCircle,
  Minus,
  Plus,
  Search,
  Shirt,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import {
  deliveryFee,
  deliveryMissingCents,
  formatCents,
  type PublicProductDto,
  type PublicStoreDto,
  type PublicStoreLayawayDto,
  type PublicStoreOrderDto,
  type PublicVariantDto,
  variantLabel,
} from '@dogui/shared';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { errorMessage } from '@/hooks/useApi';
import { PrivacyConsent } from '@/components/PrivacyConsent';
import { apiFetch } from '@/lib/api';
import { normalize } from '@/lib/text';
import { uuid } from '@/lib/uuid';
import { ShareLocationButton } from '@/components/ShareLocationButton';
import { ClosedNotice } from '@/components/ClosedNotice';
import { Shell } from '@/pages/carta/CartaPage';

interface CartLine {
  variantId: string;
  productId: string;
  quantity: number;
}

const cartKey = (slug: string) => `dogui.tienda.${slug}.carrito`;
function readCart(slug: string): CartLine[] {
  try {
    const raw = localStorage.getItem(cartKey(slug));
    return raw ? (JSON.parse(raw) as CartLine[]) : [];
  } catch {
    return [];
  }
}
function writeCart(slug: string, lines: CartLine[]) {
  try {
    localStorage.setItem(cartKey(slug), JSON.stringify(lines));
  } catch {
    /* sin almacenamiento: el carrito vive mientras la página esté abierta */
  }
}

const priceText = (p: PublicProductDto) =>
  p.minPriceCents === p.maxPriceCents
    ? formatCents(p.minPriceCents)
    : `${formatCents(p.minPriceCents)} – ${formatCents(p.maxPriceCents)}`;

/**
 * Tienda online que abre el cliente con el QR (o el enlace) de la tienda: catálogo, ficha de la
 * prenda con su talla y color, carrito (guardado en el celular) y el pedido.
 */
export function TiendaPublicaPage() {
  const { slug = '' } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const [store, setStore] = useState<PublicStoreDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const [open, setOpen] = useState<PublicProductDto | null>(null);
  const [cart, setCart] = useState<CartLine[]>(() => readCart(slug));
  const [view, setView] = useState<'catalogo' | 'carrito' | 'datos' | 'apartar'>('catalogo');

  useEffect(() => {
    apiFetch<PublicStoreDto>(`/tienda-publica/${encodeURIComponent(slug)}`, { auth: false })
      .then((s) => {
        setStore(s);
        document.title = s.name;
      })
      .catch((e: unknown) => setError(errorMessage(e)));
  }, [slug]);
  useEffect(() => writeCart(slug, cart), [slug, cart]);

  const variants = useMemo(() => {
    const m = new Map<string, { p: PublicProductDto; v: PublicVariantDto }>();
    for (const p of store?.products ?? []) for (const v of p.variants) m.set(v.id, { p, v });
    return m;
  }, [store]);
  // Lo que ya no existe o se agotó sale del carrito al cargar la tienda.
  const lines = cart.filter((l) => variants.get(l.variantId)?.v.available);
  const units = lines.reduce((s, l) => s + l.quantity, 0);
  const subtotal = lines.reduce(
    (s, l) => s + variants.get(l.variantId)!.v.priceCents * l.quantity,
    0,
  );

  const term = normalize(q.trim());
  const shown = (store?.products ?? []).filter(
    (p) =>
      (!cat || p.categoryId === cat) &&
      (!term || normalize(`${p.name} ${p.brand ?? ''}`).includes(term)),
  );

  if (error) return <Centered title="Tienda no disponible" text={error} />;
  if (!store) return <Centered title="Cargando la tienda…" />;

  function add(p: PublicProductDto, v: PublicVariantDto, n: number) {
    setCart((c) => {
      const i = c.findIndex((l) => l.variantId === v.id);
      if (i >= 0)
        return c.map((l, k) => (k === i ? { ...l, quantity: Math.min(l.quantity + n, 20) } : l));
      return [...c, { variantId: v.id, productId: p.id, quantity: n }];
    });
    setOpen(null);
  }

  return (
    <Shell carta={store}>
      <div className="pb-28">
        <header className="carta-tabs sticky top-0 z-20 border-b border-carta-line/10 bg-carta-bg/90 backdrop-blur-md">
          <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-3">
            {view !== 'catalogo' && (
              <button
                type="button"
                aria-label="Volver"
                onClick={() => setView(view === 'carrito' ? 'catalogo' : 'carrito')}
                className="-ml-2 rounded-full p-2 hover:bg-carta-line/[0.06]"
              >
                <ArrowLeft className="h-6 w-6" aria-hidden />
              </button>
            )}
            {store.logoUrl ? (
              <img
                src={store.logoUrl}
                alt=""
                className="h-11 w-11 rounded-xl object-cover ring-1 ring-carta-line/10"
                referrerPolicy="no-referrer"
              />
            ) : (
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-carta-accent text-xl font-extrabold text-carta-on-accent">
                {store.name.slice(0, 1)}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <h1 className="carta-heading truncate text-lg font-extrabold leading-tight">
                {store.name}
              </h1>
              <p className="truncate text-sm text-carta-muted">
                {view === 'catalogo'
                  ? store.eta && store.envio
                    ? `Envío en ${store.eta}`
                    : 'Tienda online'
                  : view === 'carrito'
                    ? 'Tu pedido'
                    : view === 'apartar'
                      ? 'Apartar'
                      : 'Tus datos'}
              </p>
            </div>
            {store.whatsapp && (
              <a
                href={`https://wa.me/${store.whatsapp}`}
                target="_blank"
                rel="noreferrer"
                aria-label="Escribir por WhatsApp"
                className="rounded-full bg-[#25d366] p-2.5 text-white"
              >
                <MessageCircle className="h-5 w-5" aria-hidden />
              </a>
            )}
          </div>
        </header>

        {view === 'catalogo' && (
          <main className="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-4">
            <ClosedNotice status={store.status} tone="carta" />
            <label className="relative block">
              <Search
                className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-carta-faint"
                aria-hidden
              />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Buscar prendas"
                aria-label="Buscar prendas"
                className="carta-search h-12 w-full rounded-2xl bg-carta-line/[0.06] pl-12 pr-4 text-base text-carta-text ring-1 ring-inset ring-carta-line/10 placeholder:text-carta-faint focus:outline-none focus:ring-2 focus:ring-carta-accent"
              />
            </label>
            {store.categories.length > 1 && (
              <nav
                className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]"
                aria-label="Categorías"
              >
                {[{ id: null, name: 'Todo' }, ...store.categories].map((c) => (
                  <button
                    key={c.id ?? 'todo'}
                    type="button"
                    onClick={() => setCat(c.id)}
                    className={`carta-tab h-11 shrink-0 rounded-full px-4 font-bold ${
                      cat === c.id
                        ? 'carta-tab-on bg-carta-accent text-carta-on-accent'
                        : 'text-carta-muted ring-1 ring-inset ring-carta-line/10'
                    }`}
                  >
                    {c.name}
                  </button>
                ))}
              </nav>
            )}
            {shown.length === 0 ? (
              <p className="py-16 text-center text-carta-muted">
                {store.products.length
                  ? 'Nada coincide con la búsqueda.'
                  : 'Pronto tendremos prendas aquí.'}
              </p>
            ) : (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {shown.map((p) => {
                  const soldOut = p.variants.every((v) => !v.available);
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => setOpen(p)}
                        className="carta-card group flex w-full flex-col overflow-hidden rounded-2xl bg-carta-card text-left ring-1 ring-inset ring-carta-line/[0.06] transition-transform active:scale-[0.98]"
                      >
                        <div className="relative aspect-square w-full bg-carta-photo">
                          {p.photoUrl ? (
                            <img
                              src={p.photoUrl}
                              alt=""
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className={`h-full w-full object-cover ${soldOut ? 'opacity-50 grayscale' : ''}`}
                            />
                          ) : (
                            <Shirt
                              className="absolute inset-0 m-auto h-10 w-10 text-carta-faint/50"
                              aria-hidden
                            />
                          )}
                          {soldOut && (
                            <span className="absolute left-2 top-2 rounded-full bg-slate-900/80 px-2.5 py-1 text-xs font-bold text-white">
                              Agotado
                            </span>
                          )}
                        </div>
                        <div className="flex flex-col gap-0.5 p-3">
                          <span className="carta-dish-name line-clamp-2 font-bold leading-snug">
                            {p.name}
                          </span>
                          <span className="font-extrabold text-carta-accent-text">
                            {priceText(p)}
                          </span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </main>
        )}

        {view === 'carrito' && (
          <CartView
            lines={lines}
            variants={variants}
            onQty={(id, n) =>
              setCart((c) =>
                c
                  .map((l) => (l.variantId === id ? { ...l, quantity: n } : l))
                  .filter((l) => l.quantity > 0),
              )
            }
            subtotal={subtotal}
            onNext={() => setView('datos')}
            onApartar={store.apartar ? () => setView('apartar') : null}
            apartarDias={store.apartarDias}
          />
        )}

        {view === 'datos' && (
          <CheckoutView
            store={store}
            lines={lines}
            subtotal={subtotal}
            onDone={(o) => {
              setCart([]);
              navigate(`/t/${slug}/pedido/${o.trackingToken}`, { replace: true });
            }}
          />
        )}

        {view === 'apartar' && (
          <ApartarView
            store={store}
            lines={lines}
            variants={variants}
            onDone={(a) => {
              setCart([]);
              navigate(`/t/${slug}/apartado/${a.trackingToken}`, { replace: true });
            }}
          />
        )}

        {view === 'catalogo' && units > 0 && (
          <div className="carta-bar fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t from-carta-bg via-carta-bg/95 to-transparent px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-6">
            <button
              type="button"
              onClick={() => setView('carrito')}
              className="carta-cta mx-auto flex h-14 w-full max-w-xl items-center justify-between rounded-2xl bg-carta-accent px-5 text-lg font-extrabold text-carta-on-accent shadow-lg shadow-black/25 active:scale-[0.98]"
            >
              <span className="flex items-center gap-2">
                <ShoppingBag className="h-5 w-5" aria-hidden /> Ver pedido ({units})
              </span>
              <span>{formatCents(subtotal)}</span>
            </button>
          </div>
        )}

        {open && <ProductSheet product={open} onClose={() => setOpen(null)} onAdd={add} />}
      </div>
    </Shell>
  );
}

function Centered({ title, text }: { title: string; text?: string }) {
  return (
    <Shell>
      <div className="flex min-h-dvh flex-col items-center justify-center gap-2 px-6 text-center">
        <p className="carta-heading text-2xl font-extrabold">{title}</p>
        {text && <p className="text-carta-muted">{text}</p>}
      </div>
    </Shell>
  );
}

/** Ficha de la prenda: foto, color, talla (las agotadas tachadas), cantidad y agregar. */

/**
 * Fotos del producto en la ficha: se deslizan con el dedo (scroll con imán) y, si hay más de una,
 * flechas de 44 px y puntos que indican cuál se ve.
 */
function ProductGallery({ product: p }: { product: PublicProductDto }) {
  const photos = [p.photoUrl, ...p.extraPhotos].filter((u): u is string => !!u);
  const track = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);

  if (photos.length === 0) {
    return (
      <Shirt className="absolute inset-0 m-auto h-14 w-14 text-carta-faint/50" aria-hidden />
    );
  }
  const go = (i: number) => {
    const el = track.current;
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ left: i * el.clientWidth, behavior: reduce ? 'auto' : 'smooth' });
  };
  const arrow =
    'absolute top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-carta-bg/80 text-carta-text shadow backdrop-blur disabled:opacity-0';

  return (
    <>
      <div
        ref={track}
        className="flex h-full w-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        onScroll={(e) => {
          const el = e.currentTarget;
          setAt(Math.round(el.scrollLeft / Math.max(el.clientWidth, 1)));
        }}
        aria-roledescription={photos.length > 1 ? 'carrusel' : undefined}
        aria-label={photos.length > 1 ? `Fotos de ${p.name}` : undefined}
      >
        {photos.map((url, i) => (
          <img
            key={url}
            src={url}
            alt={photos.length > 1 ? `${p.name}, foto ${i + 1} de ${photos.length}` : p.name}
            referrerPolicy="no-referrer"
            loading={i === 0 ? 'eager' : 'lazy'}
            draggable={false}
            className="h-full w-full shrink-0 snap-center object-cover"
          />
        ))}
      </div>
      {photos.length > 1 && (
        <>
          <button
            type="button"
            className={`${arrow} left-3`}
            aria-label="Foto anterior"
            disabled={at === 0}
            onClick={() => go(at - 1)}
          >
            <ChevronLeft className="h-6 w-6" aria-hidden />
          </button>
          <button
            type="button"
            className={`${arrow} right-3`}
            aria-label="Foto siguiente"
            disabled={at >= photos.length - 1}
            onClick={() => go(at + 1)}
          >
            <ChevronRight className="h-6 w-6" aria-hidden />
          </button>
          <div
            className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center gap-1.5"
            aria-hidden
          >
            {photos.map((url, i) => (
              <span
                key={url}
                className={`h-2 rounded-full bg-white shadow transition-[width,opacity] duration-200 ${
                  i === at ? 'w-5 opacity-100' : 'w-2 opacity-60'
                }`}
              />
            ))}
          </div>
          <span className="sr-only" aria-live="polite">
            Foto {at + 1} de {photos.length}
          </span>
        </>
      )}
    </>
  );
}

function ProductSheet({
  product: p,
  onClose,
  onAdd,
}: {
  product: PublicProductDto;
  onClose(): void;
  onAdd(p: PublicProductDto, v: PublicVariantDto, n: number): void;
}) {
  const firstAvail = p.variants.find((v) => v.available);
  const [color, setColor] = useState(firstAvail?.color ?? p.colors[0] ?? '');
  const [size, setSize] = useState(p.sizes.length ? '' : '');
  const [n, setN] = useState(1);
  const find = (s: string, c: string) => p.variants.find((v) => v.size === s && v.color === c);
  const chosen = p.sizes.length ? (size ? find(size, color) : undefined) : find('', color);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-label={p.name}
        className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-carta-sheet sm:rounded-3xl"
      >
        <div className="relative aspect-[4/3] w-full shrink-0 bg-carta-photo">
          <ProductGallery product={p} />
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full bg-carta-bg/80 text-carta-text shadow backdrop-blur"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        <div className="flex flex-col gap-4 overflow-y-auto p-5">
          <div>
            <h2 className="carta-heading text-2xl font-extrabold leading-tight">{p.name}</h2>
            {p.brand && <p className="text-carta-muted">{p.brand}</p>}
            <p className="mt-1 text-xl font-extrabold text-carta-accent-text">
              {formatCents(chosen?.priceCents ?? p.minPriceCents)}
            </p>
            {p.description && <p className="mt-2 text-carta-soft">{p.description}</p>}
          </div>

          {p.colors.length > 0 && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 font-bold">
                Color: <span className="font-normal">{color}</span>
              </legend>
              <div className="flex flex-wrap gap-2">
                {p.colors.map((c) => {
                  const any = p.variants.some((v) => v.color === c && v.available);
                  return (
                    <button
                      key={c}
                      type="button"
                      disabled={!any}
                      aria-pressed={color === c}
                      onClick={() => {
                        setColor(c);
                        if (size && !find(size, c)?.available) setSize('');
                      }}
                      className={`h-11 rounded-full px-4 font-bold ring-1 ring-inset disabled:opacity-40 disabled:line-through ${
                        color === c
                          ? 'bg-carta-text text-carta-bg ring-carta-text'
                          : 'ring-carta-line/20'
                      }`}
                    >
                      {c}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          )}

          {p.sizes.length > 0 && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 font-bold">Talla</legend>
              <div className="flex flex-wrap gap-2">
                {p.sizes.map((s) => {
                  const v = find(s, color);
                  const ok = !!v?.available;
                  return (
                    <button
                      key={s}
                      type="button"
                      disabled={!ok}
                      aria-pressed={size === s}
                      onClick={() => setSize(s)}
                      className={`relative h-11 min-w-[3rem] rounded-xl px-3 font-extrabold ring-1 ring-inset disabled:text-carta-faint/60 disabled:line-through ${
                        size === s
                          ? 'bg-carta-accent text-carta-on-accent ring-carta-accent'
                          : 'ring-carta-line/20'
                      }`}
                    >
                      {s}
                      {ok && v!.few && (
                        <span className="absolute -right-1 -top-2 rounded-full bg-amber-400 px-1.5 text-xs font-bold text-[#1d1c1a]">
                          ¡Últimas!
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          )}

          <div className="flex items-center justify-between">
            <span className="font-bold">Cantidad</span>
            <Stepper value={n} onChange={setN} />
          </div>
          <button
            type="button"
            disabled={!chosen?.available}
            onClick={() => chosen && onAdd(p, chosen, n)}
            className="carta-cta h-14 rounded-2xl bg-carta-accent text-lg font-extrabold text-carta-on-accent disabled:opacity-40"
          >
            {!chosen && p.sizes.length
              ? 'Elige tu talla'
              : chosen?.available
                ? 'Agregar al pedido'
                : 'Agotado'}
          </button>
        </div>
      </div>
    </div>
  );
}

function Stepper({
  value,
  onChange,
  max = 20,
}: {
  value: number;
  onChange(n: number): void;
  max?: number;
}) {
  return (
    <span className="flex items-center gap-1 rounded-full bg-carta-line/[0.06] p-1 ring-1 ring-inset ring-carta-line/10">
      <button
        type="button"
        aria-label="Menos"
        onClick={() => onChange(Math.max(1, value - 1))}
        className="rounded-full p-2 hover:bg-carta-line/[0.08]"
      >
        <Minus className="h-4 w-4" aria-hidden />
      </button>
      <span className="w-8 text-center font-extrabold tabular-nums">{value}</span>
      <button
        type="button"
        aria-label="Más"
        onClick={() => onChange(Math.min(max, value + 1))}
        className="rounded-full p-2 hover:bg-carta-line/[0.08]"
      >
        <Plus className="h-4 w-4" aria-hidden />
      </button>
    </span>
  );
}

function CartView({
  lines,
  variants,
  onQty,
  subtotal,
  onNext,
  onApartar,
  apartarDias,
}: {
  lines: CartLine[];
  variants: Map<string, { p: PublicProductDto; v: PublicVariantDto }>;
  onQty(variantId: string, n: number): void;
  subtotal: number;
  onNext(): void;
  /** La tienda deja apartar: separa las prendas y se pagan al retirar. */
  onApartar: (() => void) | null;
  apartarDias: number;
}) {
  if (lines.length === 0) {
    return <p className="py-16 text-center text-carta-muted">Tu pedido está vacío.</p>;
  }
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-3 px-4 py-4">
      {lines.map((l) => {
        const { p, v } = variants.get(l.variantId)!;
        return (
          <div
            key={l.variantId}
            className="carta-card flex gap-3 rounded-2xl bg-carta-card p-3 ring-1 ring-inset ring-carta-line/[0.06]"
          >
            <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-carta-photo">
              {p.photoUrl ? (
                <img
                  src={p.photoUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <Shirt
                  className="absolute inset-0 m-auto h-7 w-7 text-carta-faint/50"
                  aria-hidden
                />
              )}
            </div>
            <div className="flex min-w-0 flex-1 flex-col justify-between">
              <div>
                <p className="truncate font-bold">{p.name}</p>
                <p className="text-sm text-carta-muted">{variantLabel(v)}</p>
              </div>
              <div className="flex items-center justify-between">
                <Stepper value={l.quantity} onChange={(n) => onQty(l.variantId, n)} />
                <span className="font-extrabold tabular-nums">
                  {formatCents(v.priceCents * l.quantity)}
                </span>
              </div>
            </div>
            <button
              type="button"
              aria-label={`Quitar ${p.name}`}
              onClick={() => onQty(l.variantId, 0)}
              className="self-start rounded-full p-2 text-carta-faint hover:bg-carta-line/[0.06]"
            >
              <Trash2 className="h-4 w-4" aria-hidden />
            </button>
          </div>
        );
      })}
      <div className="flex justify-between px-1 text-lg font-extrabold">
        <span>Subtotal</span>
        <span>{formatCents(subtotal)}</span>
      </div>
      <button
        type="button"
        onClick={onNext}
        className="carta-cta h-14 rounded-2xl bg-carta-accent text-lg font-extrabold text-carta-on-accent"
      >
        Continuar
      </button>
      {onApartar && (
        <button
          type="button"
          onClick={onApartar}
          className="carta-pill flex h-14 flex-col items-center justify-center rounded-2xl bg-carta-line/[0.06] ring-1 ring-inset ring-carta-line/10"
        >
          <span className="flex items-center gap-2 text-lg font-extrabold">
            <Bookmark className="h-5 w-5" aria-hidden /> Apartar
          </span>
          <span className="text-sm text-carta-muted">
            Te lo guardan {apartarDias} {apartarDias === 1 ? 'día' : 'días'} · pagas al retirar
          </span>
        </button>
      )}
    </main>
  );
}

/**
 * Apartar: el cliente deja su nombre y celular; la tienda revisa y le guarda las prendas unos
 * días. No paga nada ahora: paga al retirar en la tienda.
 */
function ApartarView({
  store,
  lines,
  variants,
  onDone,
}: {
  store: PublicStoreDto;
  lines: CartLine[];
  variants: Map<string, { p: PublicProductDto; v: PublicVariantDto }>;
  onDone(a: PublicStoreLayawayDto): void;
}) {
  const [clientId] = useState(uuid);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const subtotal = lines.reduce(
    (s, l) => s + variants.get(l.variantId)!.v.priceCents * l.quantity,
    0,
  );
  const days = `${store.apartarDias} ${store.apartarDias === 1 ? 'día' : 'días'}`;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const a = await apiFetch<PublicStoreLayawayDto>(
        `/tienda-publica/${encodeURIComponent(store.slug)}/apartados`,
        {
          method: 'POST',
          auth: false,
          body: {
            clientId,
            privacyAccepted: accepted,
            customerName: name,
            phone,
            notes: notes.trim() || null,
            items: lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })),
          },
        },
      );
      onDone(a);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const input =
    'h-12 w-full rounded-2xl bg-carta-line/[0.06] px-4 text-base ring-1 ring-inset ring-carta-line/10 placeholder:text-carta-faint focus:outline-none focus:ring-2 focus:ring-carta-accent';

  return (
    <form onSubmit={submit} className="mx-auto flex max-w-xl flex-col gap-4 px-4 py-4">
      <div className="carta-card flex flex-col gap-1 rounded-2xl bg-carta-card p-4 ring-1 ring-inset ring-carta-line/[0.06]">
        <p className="flex items-center gap-2 text-lg font-extrabold">
          <Bookmark className="h-5 w-5 text-carta-accent-text" aria-hidden /> ¿Cómo funciona?
        </p>
        <p className="text-carta-muted">
          La tienda revisa que tenga tus prendas y te las guarda <strong>{days}</strong>. No pagas
          nada ahora: pagas al retirar
          {store.address ? ` en ${store.address}` : ' en la tienda'}.
        </p>
      </div>

      <section className="carta-card flex flex-col gap-1.5 rounded-2xl bg-carta-card p-4 ring-1 ring-inset ring-carta-line/[0.06]">
        {lines.map((l) => {
          const { p, v } = variants.get(l.variantId)!;
          return (
            <div key={l.variantId} className="flex justify-between gap-3">
              <span>
                {l.quantity} × {p.name} <span className="text-carta-muted">{variantLabel(v)}</span>
              </span>
              <span className="shrink-0 tabular-nums">
                {formatCents(v.priceCents * l.quantity)}
              </span>
            </div>
          );
        })}
        <div className="flex justify-between border-t border-carta-line/10 pt-2 text-lg font-extrabold">
          <span>Total</span>
          <span className="tabular-nums">{formatCents(subtotal)}</span>
        </div>
      </section>

      <label className="flex flex-col gap-1.5">
        <span className="font-bold">Tu nombre</span>
        <input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="name"
          className={input}
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="font-bold">Celular (WhatsApp)</span>
        <input
          required
          inputMode="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          autoComplete="tel"
          placeholder="0991234567"
          className={input}
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="font-bold">Nota para la tienda (opcional)</span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          maxLength={250}
          placeholder="Ej.: paso el sábado en la tarde"
          className="w-full rounded-2xl bg-carta-line/[0.06] px-4 py-3 text-base ring-1 ring-inset ring-carta-line/10 placeholder:text-carta-faint focus:outline-none focus:ring-2 focus:ring-carta-accent"
        />
      </label>
      <ClosedNotice status={store.status} tone="carta" />
      <PrivacyConsent
        checked={accepted}
        onChange={setAccepted}
        business="la tienda"
        className="text-carta-muted"
      />
      {error && (
        <p className="rounded-xl bg-red-500/15 px-3 py-2 font-bold text-red-400" role="alert">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy || lines.length === 0 || !store.status.open}
        className="carta-cta h-14 rounded-2xl bg-carta-accent text-lg font-extrabold text-carta-on-accent disabled:opacity-50"
      >
        {busy ? 'Enviando…' : 'Apartar'}
      </button>
      <p className="text-center text-sm text-carta-faint">
        La tienda te confirma por WhatsApp y en el enlace que verás ahora.
      </p>
    </form>
  );
}

function CheckoutView({
  store,
  lines,
  subtotal,
  onDone,
}: {
  store: PublicStoreDto;
  lines: CartLine[];
  subtotal: number;
  onDone(o: PublicStoreOrderDto): void;
}) {
  const [clientId] = useState(uuid);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [delivery, setDelivery] = useState<'RETIRO' | 'ENVIO'>(store.retiro ? 'RETIRO' : 'ENVIO');
  const [address, setAddress] = useState('');
  const [reference, setReference] = useState('');
  const [spot, setSpot] = useState<{ lat: number; lng: number; accuracy?: number } | null>(null);
  const [zoneId, setZoneId] = useState('');
  const [payment, setPayment] = useState<'TRANSFERENCIA' | 'AL_RECIBIR'>('TRANSFERENCIA');
  const [notes, setNotes] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasZones = store.zones.length > 0;
  const zone = store.zones.find((z) => z.id === zoneId);
  const free = store.envioGratisDesdeCents;
  const isFree = free !== null && free > 0 && subtotal >= free;
  const missing = deliveryMissingCents(subtotal, store.envioMinCents);
  const shipping =
    delivery !== 'ENVIO'
      ? 0
      : deliveryFee(subtotal, hasZones ? (zone?.feeCents ?? 0) : store.envioCents, free);
  const blocked = delivery === 'ENVIO' && missing > 0;
  /** Lo que dice la opción de envío: fijo, «desde $2» con zonas, o gratis. */
  const envioLabel = isFree
    ? 'gratis'
    : hasZones
      ? `desde ${formatCents(Math.min(...store.zones.map((z) => z.feeCents)))}`
      : formatCents(store.envioCents);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const o = await apiFetch<PublicStoreOrderDto>(
        `/tienda-publica/${encodeURIComponent(store.slug)}/pedidos`,
        {
          method: 'POST',
          auth: false,
          body: {
            clientId,
            privacyAccepted: accepted,
            items: lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })),
            delivery,
            payment,
            customerName: name,
            phone,
            email: email.trim() || null,
            address: delivery === 'ENVIO' ? address : null,
            reference: delivery === 'ENVIO' ? reference.trim() || null : null,
            lat: delivery === 'ENVIO' ? (spot?.lat ?? null) : null,
            lng: delivery === 'ENVIO' ? (spot?.lng ?? null) : null,
            zoneId: delivery === 'ENVIO' && hasZones ? zoneId || null : null,
            notes: notes.trim() || null,
          },
        },
      );
      onDone(o);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const input =
    'h-12 w-full rounded-2xl bg-carta-line/[0.06] px-4 text-base ring-1 ring-inset ring-carta-line/10 placeholder:text-carta-faint focus:outline-none focus:ring-2 focus:ring-carta-accent';
  const option = (on: boolean) =>
    `flex cursor-pointer items-start gap-3 rounded-2xl p-4 ring-2 ring-inset ${on ? 'ring-carta-accent bg-carta-line/[0.06]' : 'ring-carta-line/10'}`;

  return (
    <form onSubmit={submit} className="mx-auto flex max-w-xl flex-col gap-4 px-4 py-4">
      <label className="flex flex-col gap-1.5">
        <span className="font-bold">Tu nombre</span>
        <input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="name"
          className={input}
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="font-bold">Celular (WhatsApp)</span>
        <input
          required
          inputMode="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          autoComplete="tel"
          placeholder="0991234567"
          className={input}
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="font-bold">Correo (opcional)</span>
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          className={input}
        />
      </label>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-bold">¿Cómo lo recibes?</legend>
        {store.retiro && (
          <label className={option(delivery === 'RETIRO')}>
            <input
              type="radio"
              name="entrega"
              className="mt-1"
              checked={delivery === 'RETIRO'}
              onChange={() => setDelivery('RETIRO')}
            />
            <span>
              <span className="block font-bold">Retiro en la tienda (gratis)</span>
              {store.address && <span className="text-sm text-carta-muted">{store.address}</span>}
            </span>
          </label>
        )}
        {store.envio && (
          <label className={option(delivery === 'ENVIO')}>
            <input
              type="radio"
              name="entrega"
              className="mt-1"
              checked={delivery === 'ENVIO'}
              onChange={() => setDelivery('ENVIO')}
            />
            <span>
              <span className="block font-bold">Envío a domicilio ({envioLabel})</span>
              <span className="block text-sm text-carta-muted">
                La tienda te confirma el tiempo de entrega.
              </span>
              {store.envioMinCents > 0 && (
                <span className="block text-sm text-carta-muted">
                  Compra mínima {formatCents(store.envioMinCents)}.
                </span>
              )}
              {free !== null && free > 0 && !isFree && (
                <span className="block text-sm font-semibold text-emerald-500">
                  Envío gratis desde {formatCents(free)}: te faltan {formatCents(free - subtotal)}.
                </span>
              )}
            </span>
          </label>
        )}
        {delivery === 'ENVIO' && (
          <div className="flex flex-col gap-2">
            {blocked && (
              <p className="rounded-2xl bg-amber-400/15 px-4 py-3 font-semibold ring-1 ring-inset ring-amber-400/30">
                El envío es para compras desde {formatCents(store.envioMinCents)}. Te faltan{' '}
                {formatCents(missing)}
                {store.retiro ? ', o elige retiro en la tienda.' : '.'}
              </p>
            )}
            {hasZones && (
              <label className="flex flex-col gap-1.5">
                <span className="font-bold">Tu zona</span>
                <select
                  required
                  value={zoneId}
                  onChange={(e) => setZoneId(e.target.value)}
                  className={input}
                >
                  <option value="">Elige tu zona…</option>
                  {store.zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name} · {isFree ? 'gratis' : formatCents(z.feeCents)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <input
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Dirección (calles, número, ciudadela)"
              aria-label="Dirección"
              autoComplete="street-address"
              maxLength={250}
              className={input}
            />
            <input
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="Referencia (opcional): casa verde, junto a la farmacia…"
              aria-label="Referencia"
              maxLength={200}
              className={input}
            />
            <ShareLocationButton value={spot} onChange={setSpot} tone="carta" />
          </div>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-bold">¿Cómo pagas?</legend>
        <label className={option(payment === 'TRANSFERENCIA')}>
          <input
            type="radio"
            name="pago"
            className="mt-1"
            checked={payment === 'TRANSFERENCIA'}
            onChange={() => setPayment('TRANSFERENCIA')}
          />
          <span>
            <span className="block font-bold">Transferencia</span>
            <span className="text-sm text-carta-muted">
              Te mostramos los datos al hacer el pedido.
            </span>
          </span>
        </label>
        <label className={option(payment === 'AL_RECIBIR')}>
          <input
            type="radio"
            name="pago"
            className="mt-1"
            checked={payment === 'AL_RECIBIR'}
            onChange={() => setPayment('AL_RECIBIR')}
          />
          <span className="block font-bold">
            {delivery === 'ENVIO' ? 'Al recibir' : 'Al retirar'} (efectivo o tarjeta)
          </span>
        </label>
      </fieldset>

      <label className="flex flex-col gap-1.5">
        <span className="font-bold">Nota para la tienda (opcional)</span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          maxLength={300}
          className="w-full rounded-2xl bg-carta-line/[0.06] px-4 py-3 text-base ring-1 ring-inset ring-carta-line/10 focus:outline-none focus:ring-2 focus:ring-carta-accent"
        />
      </label>

      <div className="carta-card flex flex-col gap-1 rounded-2xl bg-carta-card p-4 ring-1 ring-inset ring-carta-line/[0.06] tabular-nums">
        <div className="flex justify-between text-carta-muted">
          <span>Prendas</span>
          <span>{formatCents(subtotal)}</span>
        </div>
        {delivery === 'ENVIO' && (!hasZones || zone) && (
          <div className="flex justify-between text-carta-muted">
            <span>Envío{zone ? ` · ${zone.name}` : ''}</span>
            <span>{shipping > 0 ? formatCents(shipping) : 'Gratis'}</span>
          </div>
        )}
        <div className="flex justify-between text-xl font-extrabold">
          <span>Total</span>
          <span>{formatCents(subtotal + shipping)}</span>
        </div>
      </div>
      <ClosedNotice status={store.status} tone="carta" />
      <PrivacyConsent
        checked={accepted}
        onChange={setAccepted}
        business="la tienda"
        className="text-carta-muted"
      />
      {error && (
        <p className="rounded-xl bg-red-500/15 px-3 py-2 font-bold text-red-400" role="alert">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy || lines.length === 0 || blocked || !store.status.open}
        className="carta-cta h-14 rounded-2xl bg-carta-accent text-lg font-extrabold text-carta-on-accent disabled:opacity-50"
      >
        {busy ? 'Enviando…' : 'Hacer pedido'}
      </button>
      <p className="text-center text-sm text-carta-faint">
        La tienda revisa el pedido y te confirma por WhatsApp.
      </p>
    </form>
  );
}

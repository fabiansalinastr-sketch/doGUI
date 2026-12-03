import { BellRing, ClipboardList, Gamepad2, Receipt, Search, ShoppingBag, X } from 'lucide-react';
import {
  type CartaDto,
  type CartaRequestDto,
  formatCents,
  MAX_CARTA_UNITS,
  type TableRequestKind,
} from '@dogui/shared';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CARTA_STYLES, cartaStyleKey, cartaStyleVars } from '@dogui/shared';
import {
  addToCart,
  type CartaLine,
  cartaFetch,
  deviceKey,
  loadCartaCart,
  loadGuestName,
  saveCartaCart,
  saveGuestName,
} from '@/lib/carta';
import { CartSheet, OrdersSheet } from './CartaSheets';
import { DishViewer, type ViewerDish } from './DishViewer';
import { CartaPhoto } from './CartaPhoto';

// El juego se descarga solo si el cliente lo abre.
const MemoryGame = lazy(() => import('./MemoryGame').then((m) => ({ default: m.MemoryGame })));

type Sheet =
  { kind: 'dish'; index: number } | { kind: 'cart' } | { kind: 'orders' } | { kind: 'game' } | null;

const isFinal = (r: CartaRequestDto) =>
  r.status === 'RECHAZADA' ||
  r.status === 'ATENDIDA' ||
  r.stage === 'ENTREGADO' ||
  r.stage === 'CANCELADO';

/**
 * Carta para el cliente (se abre al escanear el QR de la mesa). Sin cuenta ni app: mira los
 * platos, arma su pedido y lo envía; el mesero lo confirma y lo sigue en vivo.
 */
export function CartaPage() {
  const { token = '' } = useParams();
  const [carta, setCarta] = useState<CartaDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<CartaLine[]>(() => loadCartaCart(token));
  const [requests, setRequests] = useState<CartaRequestDto[]>([]);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [query, setQuery] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState<TableRequestKind | null>(null);
  const device = useMemo(() => deviceKey(), []);

  useEffect(() => {
    cartaFetch<CartaDto>(token)
      .then((c) => {
        setCarta(c);
        document.title = `${c.restaurantName} · Carta`;
      })
      .catch((e: Error) => setError(e.message));
  }, [token]);

  useEffect(() => saveCartaCart(token, lines), [token, lines]);

  const loadRequests = useCallback(
    () =>
      cartaFetch<CartaRequestDto[]>(`${token}/solicitudes?dispositivo=${device}`)
        .then(setRequests)
        .catch(() => undefined),
    [token, device],
  );

  // Seguimiento: más seguido mientras haya algo en curso.
  const active = requests.some((r) => !isFinal(r));
  useEffect(() => {
    void loadRequests();
    const id = window.setInterval(() => void loadRequests(), active ? 6000 : 30_000);
    return () => window.clearInterval(id);
  }, [loadRequests, active]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(id);
  }, [toast]);

  // Con un panel abierto, la página de atrás no se desplaza.
  useEffect(() => {
    document.body.style.overflow = sheet ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [sheet]);

  const closeSheet = useCallback(() => setSheet(null), []);

  const dishById = useMemo(
    () => new Map(carta?.categories.flatMap((c) => c.dishes.map((d) => [d.id, d] as const)) ?? []),
    [carta],
  );
  const cartLines = lines.filter((l) => dishById.get(l.dishId)?.available);
  const units = cartLines.reduce((s, l) => s + l.quantity, 0);
  const total = cartLines.reduce(
    (s, l) => s + ((dishById.get(l.dishId)?.priceCents ?? 0) + (l.extraCents ?? 0)) * l.quantity,
    0,
  );

  async function call(kind: 'MOZO' | 'CUENTA') {
    setBusy(kind);
    try {
      await cartaFetch(`${token}/solicitudes`, {
        clientId: crypto.randomUUID(),
        deviceKey: device,
        kind,
      });
      setToast(kind === 'MOZO' ? 'Listo, ya avisamos al mesero.' : 'Listo, ya pedimos tu cuenta.');
      void loadRequests();
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function sendOrder(guestName: string) {
    saveGuestName(guestName);
    await cartaFetch(`${token}/solicitudes`, {
      clientId: crypto.randomUUID(),
      deviceKey: device,
      kind: 'PEDIDO',
      guestName: guestName.trim() || null,
      items: cartLines.map(({ dishId, quantity, notes, optionIds }) => ({
        dishId,
        quantity,
        notes,
        ...(optionIds?.length ? { optionIds } : {}),
      })),
    });
    setLines([]);
    await loadRequests();
    setSheet({ kind: 'orders' });
  }

  if (error) {
    return (
      <Shell>
        <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-8 text-center">
          <ClipboardList className="h-12 w-12 text-carta-accent-text" aria-hidden />
          <p className="text-xl font-extrabold">No pudimos abrir la carta</p>
          <p className="text-carta-muted">{error}</p>
          <button type="button" className="btn-secondary mt-2" onClick={() => location.reload()}>
            Intentar de nuevo
          </button>
        </div>
      </Shell>
    );
  }
  if (!carta) {
    return (
      <Shell>
        <div className="flex min-h-screen items-center justify-center text-carta-muted">
          Abriendo la carta…
        </div>
      </Shell>
    );
  }

  const canOrder = carta.mode === 'PEDIR';
  const q = query.trim().toLocaleLowerCase('es');
  const categories = carta.categories
    .map((c) => ({
      ...c,
      dishes: q
        ? c.dishes.filter((d) =>
            `${d.name} ${d.description} ${d.ingredients.join(' ')}`
              .toLocaleLowerCase('es')
              .includes(q),
          )
        : c.dishes,
    }))
    .filter((c) => c.dishes.length > 0);
  // Todos los platos visibles en orden, para pasar de uno a otro en la ficha.
  const viewerDishes: ViewerDish[] = categories.flatMap((c) =>
    c.dishes.map((d) => ({ ...d, categoryName: c.name })),
  );
  const compact = canOrder && units > 0;
  const gamePhotos = carta.categories.flatMap((c) =>
    c.dishes.flatMap((d) => (d.available && d.photoUrl ? [d.photoUrl] : [])),
  );
  const inProgress = requests.filter((r) => r.kind === 'PEDIDO' && !isFinal(r)).length;

  return (
    <Shell carta={carta}>
      <header className="px-5 pb-4 pt-[max(1.5rem,env(safe-area-inset-top))]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {carta.logoUrl && (
              <img
                src={carta.logoUrl}
                alt=""
                className="h-14 w-14 shrink-0 rounded-2xl object-cover ring-1 ring-carta-line/10"
                referrerPolicy="no-referrer"
              />
            )}
            <div className="min-w-0">
              <p className="text-sm font-bold uppercase tracking-[0.14em] text-carta-accent-text">
                {carta.tableName}
              </p>
              <h1 className="carta-heading break-words text-[28px] font-extrabold leading-tight">
                {carta.restaurantName}
              </h1>
            </div>
          </div>
          {requests.some((r) => r.kind === 'PEDIDO') && (
            <button
              type="button"
              onClick={() => setSheet({ kind: 'orders' })}
              className="carta-pill relative flex h-12 shrink-0 items-center gap-2 rounded-full bg-carta-line/[0.06] px-4 font-bold ring-1 ring-inset ring-carta-line/10 active:scale-[0.97]"
            >
              <ClipboardList className="h-5 w-5 text-carta-accent-text" aria-hidden />
              Mis pedidos
              {inProgress > 0 && (
                <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-carta-accent px-1 text-xs font-extrabold text-carta-on-accent">
                  {inProgress}
                </span>
              )}
            </button>
          )}
        </div>
        <label className="relative mt-4 block">
          <span className="sr-only">Buscar en la carta</span>
          <Search
            className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-carta-faint"
            aria-hidden
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar un plato"
            className="carta-search h-12 w-full rounded-2xl bg-carta-line/[0.06] pl-12 pr-4 text-base text-carta-text ring-1 ring-inset ring-carta-line/10 placeholder:text-carta-faint focus:outline-none focus:ring-2 focus:ring-carta-accent"
          />
        </label>
        {carta.game && (
          <button
            type="button"
            onClick={() => setSheet({ kind: 'game' })}
            className="carta-pill mt-3 flex h-12 w-full items-center gap-3 rounded-2xl bg-carta-line/[0.06] px-4 text-left font-bold ring-1 ring-inset ring-carta-line/10 active:scale-[0.98]"
          >
            <Gamepad2 className="h-5 w-5 shrink-0 text-carta-accent-text" aria-hidden />
            <span className="flex-1">Juega mientras esperas</span>
            <span className="text-sm font-semibold text-carta-faint">2 min</span>
          </button>
        )}
      </header>

      <CategoryTabs categories={categories} />

      <main className="flex flex-col gap-8 px-5 pb-40 pt-4">
        {categories.length === 0 && (
          <p className="py-16 text-center text-carta-muted">
            {q ? 'No encontramos ese plato.' : 'La carta está vacía por ahora.'}
          </p>
        )}
        {categories.map((c) => (
          <section key={c.id} id={`cat-${c.id}`} className="scroll-mt-20">
            <h2 className="carta-heading mb-3 text-xl font-extrabold">{c.name}</h2>
            <ul className="flex flex-col gap-3">
              {c.dishes.map((d) => (
                <li key={d.id}>
                  <button
                    type="button"
                    onClick={() =>
                      setSheet({
                        kind: 'dish',
                        index: viewerDishes.findIndex((x) => x.id === d.id),
                      })
                    }
                    className={`carta-card flex w-full gap-4 rounded-3xl bg-carta-card p-3 pl-4 text-left ring-1 ring-inset ring-carta-line/[0.06] transition-transform duration-150 active:scale-[0.98] ${
                      d.available ? '' : 'opacity-60'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 flex-col py-1">
                      <span className="carta-dish-name text-[17px] font-extrabold leading-snug">
                        {d.name}
                      </span>
                      {d.description && (
                        <span className="mt-1 line-clamp-2 text-sm text-carta-muted">
                          {d.description}
                        </span>
                      )}
                      {d.ingredients.length > 0 && (
                        <span className="mt-1 line-clamp-2 text-xs font-semibold text-carta-faint">
                          {d.ingredients.join(' · ')}
                        </span>
                      )}
                      <span className="mt-auto pt-2 text-lg font-extrabold text-carta-accent-text">
                        {d.available ? formatCents(d.priceCents) : 'Agotado'}
                      </span>
                    </div>
                    <CartaPhoto
                      url={d.photoUrl}
                      name={d.name}
                      className="h-28 w-28 rounded-2xl"
                      muted={!d.available}
                    />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {!carta.pricesIncludeIva && (
          <p className="text-center text-sm text-carta-faint">Precios sin IVA.</p>
        )}
      </main>

      {/* Barra inferior: llamar al mozo, pedir la cuenta y el pedido en curso. */}
      <div className="carta-bar fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t from-carta-bg via-carta-bg/95 to-transparent px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-8">
        <div className="mx-auto flex max-w-xl gap-2">
          {/* Con un pedido armado, los avisos quedan como íconos para dar lugar al pedido. */}
          {(
            [
              ['MOZO', BellRing, 'Mesero', 'Avisando…', 'Llamar al mesero'],
              ['CUENTA', Receipt, 'Cuenta', 'Pidiendo…', 'Pedir la cuenta'],
            ] as const
          ).map(([kind, Icon, label, working, aria]) => (
            <button
              key={kind}
              type="button"
              disabled={busy !== null}
              onClick={() => void call(kind)}
              aria-label={compact ? aria : undefined}
              className={`carta-fab flex h-14 items-center justify-center gap-2 rounded-2xl bg-carta-line/[0.08] font-bold ring-1 ring-inset ring-carta-line/10 backdrop-blur active:scale-[0.97] disabled:opacity-60 ${
                compact ? 'w-14 shrink-0' : 'carta-fab-full flex-1'
              }`}
            >
              <Icon className="h-5 w-5 text-carta-accent-text" aria-hidden />
              {!compact && (busy === kind ? working : label)}
            </button>
          ))}
          {compact && (
            <button
              type="button"
              onClick={() => setSheet({ kind: 'cart' })}
              className="carta-cta flex h-14 flex-1 items-center justify-between gap-2 rounded-2xl bg-carta-accent px-4 font-extrabold text-carta-on-accent shadow-lg shadow-black/25 active:scale-[0.97]"
            >
              <span className="flex items-center gap-2">
                <ShoppingBag className="h-5 w-5" aria-hidden />
                Ver pedido · {units}
              </span>
              <span>{formatCents(total)}</span>
            </button>
          )}
        </div>
      </div>

      {toast && (
        <div
          role="status"
          className="toast-in fixed inset-x-4 top-[max(1rem,env(safe-area-inset-top))] z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl bg-emerald-500 px-4 py-3 font-bold text-[#06210f] shadow-xl"
        >
          {toast}
          <button type="button" onClick={() => setToast(null)} aria-label="Cerrar aviso">
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
      )}

      {sheet?.kind === 'dish' && viewerDishes[sheet.index] && (
        <DishViewer
          dishes={viewerDishes}
          index={sheet.index}
          canOrder={canOrder}
          allowNotes={carta.allowNotes}
          maxUnits={MAX_CARTA_UNITS - units}
          cartUnits={units}
          onIndex={(index) => setSheet({ kind: 'dish', index })}
          onClose={() => setSheet(null)}
          onOpenCart={() => setSheet({ kind: 'cart' })}
          onAdd={(item) => {
            setLines((ls) => addToCart(ls, item));
            setSheet(null);
            setToast(`Agregado: ${viewerDishes[sheet.index]!.name}`);
          }}
        />
      )}
      {sheet?.kind === 'cart' && (
        <CartSheet
          lines={cartLines}
          dishById={dishById}
          total={total}
          pricesIncludeIva={carta.pricesIncludeIva}
          serviceRateBp={carta.serviceRateBp}
          initialName={loadGuestName()}
          onChange={setLines}
          onClose={() => setSheet(null)}
          onSend={sendOrder}
        />
      )}
      {sheet?.kind === 'orders' && (
        <OrdersSheet requests={requests} onClose={() => setSheet(null)} />
      )}
      {sheet?.kind === 'game' && (
        <Suspense fallback={null}>
          <MemoryGame
            game={{
              photos: gamePhotos,
              style: carta.style,
              color: carta.color,
              logoUrl: carta.logoUrl,
            }}
            businessName={carta.restaurantName}
            onClose={closeSheet}
          />
        </Suspense>
      )}
    </Shell>
  );
}

export function Shell({
  carta,
  children,
}: {
  carta?: Pick<CartaDto, 'style' | 'color'> | null;
  children: React.ReactNode;
}) {
  return (
    <div
      data-carta-style={cartaStyleKey(carta?.style)}
      className="carta-page min-h-screen bg-carta-bg text-carta-text"
      style={
        {
          ...cartaStyleVars(carta?.style, carta?.color),
          // Los estilos claros usan controles claros del navegador (casillas, listas).
          colorScheme: CARTA_STYLES[cartaStyleKey(carta?.style)].light ? 'light' : 'dark',
        } as React.CSSProperties
      }
    >
      {children}
    </div>
  );
}

/** Pestañas de categorías: fijas arriba, marcan la sección visible y llevan a ella. */
export function CategoryTabs({ categories }: { categories: { id: string; name: string }[] }) {
  const [current, setCurrent] = useState<string | null>(categories[0]?.id ?? null);
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const els = categories
      .map((c) => document.getElementById(`cat-${c.id}`))
      .filter((e): e is HTMLElement => !!e);
    const obs = new IntersectionObserver(
      (entries) => {
        const top = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setCurrent(top.target.id.slice(4));
      },
      { rootMargin: '-80px 0px -60% 0px' },
    );
    els.forEach((e) => obs.observe(e));
    return () => obs.disconnect();
  }, [categories]);

  // La pestaña activa queda a la vista dentro de la barra.
  useEffect(() => {
    bar.current
      ?.querySelector(`[data-cat="${current}"]`)
      ?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }, [current]);

  if (categories.length < 2) return null;
  return (
    <nav
      ref={bar}
      aria-label="Categorías"
      className="carta-tabs sticky top-0 z-20 flex gap-1 overflow-x-auto bg-carta-bg/90 px-3 py-2 backdrop-blur-md [scrollbar-width:none]"
    >
      {categories.map((c) => (
        <button
          key={c.id}
          type="button"
          data-cat={c.id}
          onClick={() =>
            document.getElementById(`cat-${c.id}`)?.scrollIntoView({ behavior: 'smooth' })
          }
          className={`carta-tab h-10 shrink-0 rounded-full px-4 text-[15px] font-bold transition-colors duration-150 ${
            current === c.id
              ? 'carta-tab-on bg-carta-accent text-carta-on-accent'
              : 'text-carta-muted'
          }`}
        >
          {c.name}
        </button>
      ))}
    </nav>
  );
}

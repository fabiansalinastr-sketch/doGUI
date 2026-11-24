import { ClipboardList, MessageCircle, Search, ShoppingBag, X } from 'lucide-react';
import {
  deliveryFee,
  deliveryMissingCents,
  formatCents,
  formatRate,
  MAX_CARTA_UNITS,
  type PublicMenuDto,
  type PublicWebOrderDto,
} from '@dogui/shared';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { PrivacyConsent } from '@/components/PrivacyConsent';
import { addToCart, type CartaLine, loadCartaCart, saveCartaCart } from '@/lib/carta';
import { CartaPhoto } from './CartaPhoto';
import { CategoryTabs, Shell } from './CartaPage';
import { CartSheet, SheetFrame } from './CartaSheets';
import { DishViewer, type ViewerDish } from './DishViewer';
import { ShareLocationButton } from '@/components/ShareLocationButton';
import { ClosedNotice } from '@/components/ClosedNotice';

type Sheet = { kind: 'dish'; index: number } | { kind: 'cart' } | { kind: 'datos' } | null;

/** Llamadas públicas de la carta online (sin sesión). */
async function pedirFetch<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/pedir-publico/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error('Sin conexión. Revisa tu internet e intenta de nuevo.');
  }
  if (!res.ok) {
    let message = 'Algo salió mal. Intenta de nuevo.';
    try {
      const b = (await res.json()) as { message?: string };
      if (b.message) message = b.message;
    } catch {
      /* sin cuerpo */
    }
    if (res.status === 429) message = 'Demasiados intentos. Espera un momento.';
    throw new Error(message);
  }
  return (await res.json()) as T;
}

const lastKey = (slug: string) => `dogui.pedir.${slug}.ultimo`;
function readLast(slug: string): string | null {
  try {
    return localStorage.getItem(lastKey(slug));
  } catch {
    return null;
  }
}

/**
 * Carta online del restaurante (enlace o QR del local): el cliente elige sus platos y pide a
 * domicilio o para retirar. El restaurante lo acepta y pasa a cocina.
 */
export function PedirPage() {
  const { slug = '' } = useParams();
  const navigate = useNavigate();
  const cartKey = `pedir-${slug}`;
  const [menu, setMenu] = useState<PublicMenuDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<CartaLine[]>(() => loadCartaCart(cartKey));
  const [sheet, setSheet] = useState<Sheet>(null);
  const [query, setQuery] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const last = readLast(slug);

  useEffect(() => {
    pedirFetch<PublicMenuDto>(encodeURIComponent(slug))
      .then((m) => {
        setMenu(m);
        document.title = `${m.restaurantName} · Pedir`;
      })
      .catch((e: Error) => setError(e.message));
  }, [slug]);
  useEffect(() => saveCartaCart(cartKey, lines), [cartKey, lines]);
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3000);
    return () => window.clearTimeout(id);
  }, [toast]);
  useEffect(() => {
    document.body.style.overflow = sheet ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [sheet]);

  const dishById = useMemo(
    () => new Map(menu?.categories.flatMap((c) => c.dishes.map((d) => [d.id, d] as const)) ?? []),
    [menu],
  );
  const cartLines = lines.filter((l) => dishById.get(l.dishId)?.available);
  const units = cartLines.reduce((s, l) => s + l.quantity, 0);
  const subtotal = cartLines.reduce(
    (s, l) => s + ((dishById.get(l.dishId)?.priceCents ?? 0) + (l.extraCents ?? 0)) * l.quantity,
    0,
  );

  if (error) {
    return (
      <Shell>
        <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-8 text-center">
          <ClipboardList className="h-12 w-12 text-carta-accent-text" aria-hidden />
          <p className="text-xl font-extrabold">No pudimos abrir la carta</p>
          <p className="text-carta-muted">{error}</p>
        </div>
      </Shell>
    );
  }
  if (!menu) {
    return (
      <Shell>
        <div className="flex min-h-screen items-center justify-center text-carta-muted">
          Abriendo la carta…
        </div>
      </Shell>
    );
  }

  const q = query.trim().toLocaleLowerCase('es');
  const categories = menu.categories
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
  const viewerDishes: ViewerDish[] = categories.flatMap((c) =>
    c.dishes.map((d) => ({ ...d, categoryName: c.name })),
  );
  const ways = [menu.envio && 'A domicilio', menu.retiro && 'Para retirar'].filter(Boolean);

  return (
    <Shell carta={menu}>
      <header className="px-5 pb-4 pt-[max(1.5rem,env(safe-area-inset-top))]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {menu.logoUrl && (
              <img
                src={menu.logoUrl}
                alt=""
                className="h-14 w-14 shrink-0 rounded-2xl object-cover ring-1 ring-carta-line/10"
                referrerPolicy="no-referrer"
              />
            )}
            <div className="min-w-0">
              <p className="text-sm font-bold uppercase tracking-[0.14em] text-carta-accent-text">
                {ways.join(' · ')}
                {menu.eta && ` · ${menu.eta}`}
              </p>
              <h1 className="carta-heading break-words text-[28px] font-extrabold leading-tight">
                {menu.restaurantName}
              </h1>
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            {last && (
              <Link
                to={`/pedir/${slug}/pedido/${last}`}
                className="carta-pill flex h-12 items-center gap-2 rounded-full bg-carta-line/[0.06] px-4 font-bold ring-1 ring-inset ring-carta-line/10"
              >
                <ClipboardList className="h-5 w-5 text-carta-accent-text" aria-hidden />
                Mi pedido
              </Link>
            )}
            {menu.whatsapp && (
              <a
                href={`https://wa.me/${menu.whatsapp}`}
                target="_blank"
                rel="noreferrer"
                aria-label="Escribir por WhatsApp"
                className="flex h-12 w-12 items-center justify-center rounded-full bg-[#25d366] text-white"
              >
                <MessageCircle className="h-6 w-6" aria-hidden />
              </a>
            )}
          </div>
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
      </header>

      {!menu.status.open && (
        <div className="px-5 pb-3">
          <ClosedNotice status={menu.status} tone="carta" />
        </div>
      )}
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
                    className={`carta-card flex w-full gap-4 rounded-3xl bg-carta-card p-3 pl-4 text-left ring-1 ring-inset ring-carta-line/[0.06] active:scale-[0.98] ${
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
      </main>

      {units > 0 && (
        <div className="carta-bar fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t from-carta-bg via-carta-bg/95 to-transparent px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-8">
          <button
            type="button"
            onClick={() => setSheet({ kind: 'cart' })}
            className="carta-cta mx-auto flex h-14 w-full max-w-xl items-center justify-between gap-2 rounded-2xl bg-carta-accent px-4 font-extrabold text-carta-on-accent shadow-lg shadow-black/25 active:scale-[0.97]"
          >
            <span className="flex items-center gap-2">
              <ShoppingBag className="h-5 w-5" aria-hidden />
              Ver pedido · {units}
            </span>
            <span>{formatCents(subtotal)}</span>
          </button>
        </div>
      )}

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
          canOrder
          allowNotes={menu.allowNotes}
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
          total={subtotal}
          pricesIncludeIva={menu.pricesIncludeIva}
          serviceRateBp={menu.serviceRateBp}
          initialName=""
          askName={false}
          sendLabel="Continuar"
          hint={null}
          onChange={setLines}
          onClose={() => setSheet(null)}
          onSend={async () => setSheet({ kind: 'datos' })}
        />
      )}
      {sheet?.kind === 'datos' && (
        <CheckoutSheet
          menu={menu}
          lines={cartLines}
          subtotal={subtotal}
          onClose={() => setSheet({ kind: 'cart' })}
          onDone={(o) => {
            try {
              localStorage.setItem(lastKey(slug), o.trackingToken);
            } catch {
              /* modo privado */
            }
            setLines([]);
            setSheet(null);
            navigate(`/pedir/${slug}/pedido/${o.trackingToken}`);
          }}
        />
      )}
    </Shell>
  );
}

function CheckoutSheet({
  menu,
  lines,
  subtotal,
  onClose,
  onDone,
}: {
  menu: PublicMenuDto;
  lines: CartaLine[];
  subtotal: number;
  onClose(): void;
  onDone(o: PublicWebOrderDto): void;
}) {
  const [clientId] = useState(() => crypto.randomUUID());
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [delivery, setDelivery] = useState<'RETIRO' | 'ENVIO'>(menu.envio ? 'ENVIO' : 'RETIRO');
  const [zoneId, setZoneId] = useState('');
  const [address, setAddress] = useState('');
  const [reference, setReference] = useState('');
  const [spot, setSpot] = useState<{ lat: number; lng: number; accuracy?: number } | null>(null);
  const [payment, setPayment] = useState<'TRANSFERENCIA' | 'AL_RECIBIR'>('AL_RECIBIR');
  const [notes, setNotes] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasZones = menu.zones.length > 0;
  const zone = menu.zones.find((z) => z.id === zoneId);
  const free = menu.envioGratisDesdeCents;
  const isFree = free !== null && free > 0 && subtotal >= free;
  const missing = deliveryMissingCents(subtotal, menu.envioMinCents);
  const blocked = delivery === 'ENVIO' && missing > 0;
  const shipping =
    delivery === 'ENVIO'
      ? deliveryFee(subtotal, hasZones ? (zone?.feeCents ?? 0) : menu.envioCents, free)
      : 0;
  const extras = [
    !menu.pricesIncludeIva ? 'IVA' : null,
    menu.serviceRateBp > 0 ? `${formatRate(menu.serviceRateBp)} de servicio` : null,
  ].filter(Boolean);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const o = await pedirFetch<PublicWebOrderDto>(`${encodeURIComponent(menu.slug)}/pedidos`, {
        clientId,
        privacyAccepted: accepted,
        items: lines.map(({ dishId, quantity, notes: n, optionIds }) => ({
          dishId,
          quantity,
          notes: n,
          ...(optionIds?.length ? { optionIds } : {}),
        })),
        delivery,
        payment,
        customerName: name,
        phone,
        address: delivery === 'ENVIO' ? address : null,
        reference: delivery === 'ENVIO' ? reference.trim() || null : null,
        lat: delivery === 'ENVIO' ? (spot?.lat ?? null) : null,
        lng: delivery === 'ENVIO' ? (spot?.lng ?? null) : null,
        zoneId: delivery === 'ENVIO' && hasZones ? zoneId || null : null,
        notes: notes.trim() || null,
      });
      onDone(o);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const input =
    'h-12 w-full rounded-2xl bg-carta-line/[0.06] px-4 text-base ring-1 ring-inset ring-carta-line/10 placeholder:text-carta-faint focus:outline-none focus:ring-2 focus:ring-carta-accent';
  const option = (on: boolean) =>
    `flex cursor-pointer items-start gap-3 rounded-2xl p-4 ring-2 ring-inset ${on ? 'ring-carta-accent bg-carta-line/[0.06]' : 'ring-carta-line/10'}`;

  return (
    <SheetFrame
      title="Tus datos"
      onClose={onClose}
      footer={
        <div className="flex flex-col gap-2">
          {error && (
            <p role="alert" className="rounded-xl bg-red-500/15 px-3 py-2 font-bold text-red-300">
              {error}
            </p>
          )}
          <div className="flex justify-between text-carta-muted">
            <span>Platos</span>
            <span>{formatCents(subtotal)}</span>
          </div>
          {delivery === 'ENVIO' && (!hasZones || zone) && (
            <div className="flex justify-between text-carta-muted">
              <span>Envío{zone ? ` · ${zone.name}` : ''}</span>
              <span>{shipping > 0 ? formatCents(shipping) : 'Gratis'}</span>
            </div>
          )}
          <div className="flex items-baseline justify-between">
            <span className="text-carta-muted">Total</span>
            <span className="text-2xl font-extrabold">{formatCents(subtotal + shipping)}</span>
          </div>
          {extras.length > 0 && (
            <p className="-mt-1 text-right text-sm text-carta-faint">
              Al cobrar se suma {extras.join(' y ')}: verás el total exacto al enviar.
            </p>
          )}
          {!menu.status.open && <ClosedNotice status={menu.status} tone="carta" />}
          <button
            type="submit"
            form="pedir-datos"
            disabled={busy || blocked || lines.length === 0 || !menu.status.open}
            className="mt-1 flex h-14 items-center justify-center rounded-2xl bg-carta-accent text-lg font-extrabold text-carta-on-accent active:scale-[0.98] disabled:opacity-60"
          >
            {busy ? 'Enviando…' : 'Hacer pedido'}
          </button>
        </div>
      }
    >
      <form id="pedir-datos" onSubmit={submit} className="flex flex-col gap-4 px-5 py-4">
        <label className="flex flex-col gap-1.5">
          <span className="font-bold">Tu nombre</span>
          <input
            required
            minLength={2}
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

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 font-bold">¿Cómo lo recibes?</legend>
          {menu.envio && (
            <label className={option(delivery === 'ENVIO')}>
              <input
                type="radio"
                name="entrega"
                className="mt-1"
                checked={delivery === 'ENVIO'}
                onChange={() => setDelivery('ENVIO')}
              />
              <span>
                <span className="block font-bold">A domicilio</span>
                {menu.envioMinCents > 0 && (
                  <span className="block text-sm text-carta-muted">
                    Pedido mínimo {formatCents(menu.envioMinCents)}.
                  </span>
                )}
                {free !== null && free > 0 && (
                  <span className="block text-sm font-semibold text-carta-accent-text">
                    {isFree
                      ? '¡Tu envío es gratis!'
                      : `Envío gratis desde ${formatCents(free)}: te faltan ${formatCents(free - subtotal)}.`}
                  </span>
                )}
              </span>
            </label>
          )}
          {menu.retiro && (
            <label className={option(delivery === 'RETIRO')}>
              <input
                type="radio"
                name="entrega"
                className="mt-1"
                checked={delivery === 'RETIRO'}
                onChange={() => setDelivery('RETIRO')}
              />
              <span>
                <span className="block font-bold">Retiro en el local (sin costo)</span>
                {menu.address && <span className="text-sm text-carta-muted">{menu.address}</span>}
              </span>
            </label>
          )}
          {delivery === 'ENVIO' && (
            <div className="flex flex-col gap-2">
              {blocked && (
                <p className="rounded-2xl bg-amber-400/15 px-4 py-3 font-semibold">
                  El envío es para pedidos desde {formatCents(menu.envioMinCents)}. Te faltan{' '}
                  {formatCents(missing)}
                  {menu.retiro ? ', o elige retiro en el local.' : '.'}
                </p>
              )}
              {hasZones && (
                <select
                  required
                  value={zoneId}
                  onChange={(e) => setZoneId(e.target.value)}
                  aria-label="Tu zona"
                  className={input}
                >
                  <option value="">Elige tu zona…</option>
                  {menu.zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name} · {isFree ? 'gratis' : formatCents(z.feeCents)}
                    </option>
                  ))}
                </select>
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
                placeholder="Referencia (opcional): edificio azul, junto a…"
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
          <label className={option(payment === 'AL_RECIBIR')}>
            <input
              type="radio"
              name="pago"
              className="mt-1"
              checked={payment === 'AL_RECIBIR'}
              onChange={() => setPayment('AL_RECIBIR')}
            />
            <span className="font-bold">
              {delivery === 'ENVIO' ? 'Al recibir' : 'Al retirar'} (efectivo o tarjeta)
            </span>
          </label>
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
        </fieldset>

        <label className="flex flex-col gap-1.5">
          <span className="font-bold">Nota para el restaurante (opcional)</span>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            maxLength={300}
            className="w-full rounded-2xl bg-carta-line/[0.06] px-4 py-3 text-base ring-1 ring-inset ring-carta-line/10 focus:outline-none focus:ring-2 focus:ring-carta-accent"
          />
        </label>

        <PrivacyConsent checked={accepted} onChange={setAccepted} className="text-carta-muted" />
      </form>
    </SheetFrame>
  );
}

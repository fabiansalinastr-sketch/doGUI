import { Check, ShoppingBag, UtensilsCrossed } from 'lucide-react';
import {
  CARTA_STYLES,
  type CartaStyle,
  cartaStyleKey,
  cartaStyleVars,
  formatCents,
  HEX_COLOR_RE,
  type MenuResponse,
  type ProductDto,
} from '@dogui/shared';
import { type CSSProperties } from 'react';
import { PhotoPicker } from '@/components/PhotoPicker';
import { useApiGet } from '@/hooks/useApi';

/**
 * Ajustes → Estilo de la carta (o de la tienda online): los 7 estilos, el color de la marca, el
 * logo y una vista previa en un celular de muestra con los platos del restaurante o los
 * productos de la tienda.
 */
export function CartaStylePicker({
  restaurantName,
  store = false,
  style,
  color,
  logoUrl,
  onChange,
}: {
  restaurantName: string;
  /** Tienda: textos y vista previa con productos, sin mesas ni platos. */
  store?: boolean;
  style: string;
  color: string;
  logoUrl: string;
  onChange(patch: { style?: string; color?: string; logoUrl?: string }): void;
}) {
  const menu = useApiGet<MenuResponse>(store ? null : '/menu');
  const products = useApiGet<ProductDto[]>(store ? '/products' : null);
  const brand = HEX_COLOR_RE.test(color) ? color : null;
  // Lo que sale en la vista previa: platos del menú o productos activos de la tienda online.
  const items = store
    ? products.data
        ?.filter((p) => !p.archived && p.online)
        .map((p) => ({
          id: p.id,
          name: p.name,
          sub: p.brand ?? '',
          priceCents: p.priceCents,
          photoUrl: p.photoUrl,
        }))
    : menu.data?.categories
        .flatMap((c) => c.dishes)
        .map((d) => ({
          id: d.id,
          name: d.name,
          sub: d.ingredients.join(' · '),
          priceCents: d.priceCents,
          photoUrl: d.photoUrl,
        }));
  const ItemIcon = store ? ShoppingBag : UtensilsCrossed;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          {(Object.keys(CARTA_STYLES) as CartaStyle[]).map((key) => {
            const s = CARTA_STYLES[key];
            const on = style === key;
            const vars = cartaStyleVars(key, brand) as CSSProperties;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={on}
                onClick={() => onChange({ style: key })}
                className={`flex flex-col gap-2 rounded-2xl p-2 text-left ring-2 transition-colors ${
                  on ? 'ring-brand-500' : 'ring-slate-700 hover:ring-slate-500'
                }`}
              >
                {/* Muestra del estilo */}
                <span
                  style={vars}
                  className="flex h-20 flex-col justify-between rounded-xl bg-carta-bg p-2.5 ring-1 ring-carta-line/10"
                >
                  <span className="carta-heading text-sm font-extrabold text-carta-text">
                    {store ? 'Tienda' : 'Carta'}
                  </span>
                  <span className="flex items-center justify-between">
                    <span className="h-2 w-12 rounded-full bg-carta-muted/60" />
                    <span className="rounded-full bg-carta-accent px-2 text-[11px] font-extrabold text-carta-on-accent">
                      $9,50
                    </span>
                  </span>
                </span>
                <span className="flex items-center gap-1.5 px-1 font-bold">
                  {on && <Check className="h-4 w-4 text-brand-400" aria-hidden />}
                  {s.label}
                </span>
                <span className="px-1 text-xs leading-snug text-slate-400">
                  {store ? s.storeDescription : s.description}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span className="font-semibold">Color de tu marca</span>
            <span className="flex items-center gap-2">
              <input
                type="color"
                value={brand ?? CARTA_STYLES[(style as CartaStyle) ?? 'NOCHE']?.accent ?? '#d4692b'}
                onChange={(e) => onChange({ color: e.target.value })}
                className="h-12 w-16 cursor-pointer rounded-xl border border-slate-700 bg-slate-800 p-1"
                aria-label="Color de la marca"
              />
              <span className="font-mono text-sm text-slate-400">{brand ?? 'el del estilo'}</span>
            </span>
          </label>
          {brand && (
            <button
              type="button"
              className="btn-secondary text-base"
              onClick={() => onChange({ color: '' })}
            >
              Usar el del estilo
            </button>
          )}
        </div>

        <div className="flex flex-col gap-1">
          <span className="font-semibold">
            {store ? 'Logo de la tienda (opcional)' : 'Logo del restaurante (opcional)'}
          </span>
          <p className="text-sm text-slate-400">
            {store
              ? 'Sale arriba en la tienda online y al centro de su QR. Mejor si es cuadrado.'
              : 'Sale arriba en la carta y en los carteles QR. Mejor si es cuadrado.'}
          </p>
          <PhotoPicker value={logoUrl} name="logo" onChange={(url) => onChange({ logoUrl: url })} />
        </div>
      </div>

      {/* Vista previa en un celular */}
      <div className="flex flex-col items-center gap-2">
        <span className="text-sm font-semibold text-slate-400">Así lo ven tus clientes</span>
        <div className="w-[260px] rounded-[2.2rem] bg-slate-950 p-2.5 shadow-2xl ring-1 ring-slate-700">
          <div
            style={cartaStyleVars(style, brand) as CSSProperties}
            data-carta-style={cartaStyleKey(style)}
            className="carta-page h-[480px] overflow-hidden rounded-[1.7rem] bg-carta-bg px-3.5 py-4 text-carta-text"
          >
            <div className="flex items-center gap-2.5">
              {logoUrl && (
                <img
                  src={logoUrl}
                  alt=""
                  className="h-10 w-10 rounded-xl object-cover"
                  referrerPolicy="no-referrer"
                />
              )}
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-carta-accent-text">
                  {store ? 'Tienda online' : 'Mesa 4'}
                </p>
                <p className="carta-heading truncate text-lg font-extrabold leading-tight">
                  {restaurantName || (store ? 'Tu tienda' : 'Tu restaurante')}
                </p>
              </div>
            </div>
            <div className="mt-3 h-8 rounded-xl bg-carta-line/[0.06] ring-1 ring-inset ring-carta-line/10" />
            <div className="mt-3 flex gap-1.5">
              <span className="rounded-full bg-carta-accent px-2.5 py-1 text-[11px] font-bold text-carta-on-accent">
                {store ? 'Todo' : (menu.data?.categories[0]?.name ?? 'Platos')}
              </span>
              <span className="px-2 py-1 text-[11px] font-bold text-carta-muted">
                {store ? 'Novedades' : 'Bebidas'}
              </span>
            </div>
            <div className="mt-3 flex flex-col gap-2">
              {(items?.slice(0, 4) ?? []).map((d) => (
                <div
                  key={d.id}
                  className="carta-card flex gap-2.5 rounded-2xl bg-carta-card p-2 pl-2.5 ring-1 ring-inset ring-carta-line/[0.06]"
                >
                  <div className="min-w-0 flex-1 py-0.5">
                    <p className="carta-heading truncate text-[13px] font-extrabold">{d.name}</p>
                    {d.sub && (
                      <p className="truncate text-[10px] font-semibold text-carta-faint">{d.sub}</p>
                    )}
                    <p className="mt-1 text-[13px] font-extrabold text-carta-accent-text">
                      {formatCents(d.priceCents)}
                    </p>
                  </div>
                  <div className="carta-photo relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-carta-photo">
                    {d.photoUrl ? (
                      <img
                        src={d.photoUrl}
                        alt=""
                        className="h-full w-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <ItemIcon
                        className="absolute inset-0 m-auto h-5 w-5 text-carta-faint/50"
                        aria-hidden
                      />
                    )}
                  </div>
                </div>
              ))}
              {items && items.length === 0 && (
                <p className="py-6 text-center text-xs text-carta-muted">
                  {store
                    ? 'Agrega productos para verlos aquí.'
                    : 'Agrega platos en Menú para verlos aquí.'}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

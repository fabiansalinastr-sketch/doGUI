import {
  Archive,
  Bike,
  Boxes,
  ChevronRight,
  Globe,
  QrCode,
  LayoutDashboard,
  PackagePlus,
  ReceiptText,
  Settings2,
  ShoppingCart,
  Users,
} from 'lucide-react';
import { type OnlineOrdersSummaryDto, SocketEvents } from '@dogui/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { AppShell } from '@/components/AppShell';
import { ic } from '@/lib/icon';
import { useApiGet } from '@/hooks/useApi';
import { useLiveReload } from '@/hooks/useLiveReload';
import { useNewOrderAlert } from '@/hooks/useNewOrderAlert';

const LIVE = [SocketEvents.STORE_ORDERS_CHANGED, SocketEvents.LAYAWAYS_CHANGED] as const;

const TABS = [
  { to: '/tienda', label: 'Resumen', Icon: LayoutDashboard, end: true, ownerOnly: true },
  { to: '/tienda/vender', label: 'Vender', Icon: ShoppingCart },
  { to: '/tienda/ventas', label: 'Ventas', Icon: ReceiptText },
  { to: '/tienda/apartados', label: 'Apartados', Icon: Archive },
  { to: '/tienda/pedidos', label: 'Pedidos web', Icon: Globe },
  { to: '/tienda/delivery', label: 'Delivery', Icon: Bike },
  { to: '/tienda/online', label: 'Tienda online', Icon: QrCode, ownerOnly: true },
  { to: '/tienda/productos', label: 'Productos', Icon: Boxes, ownerOnly: true },
  { to: '/tienda/entrada', label: 'Entrada de mercadería', Icon: PackagePlus, ownerOnly: true },
  { to: '/admin/usuarios', label: 'Usuarios', Icon: Users, ownerOnly: true },
  { to: '/admin/ajustes', label: 'Ajustes', Icon: Settings2, ownerOnly: true },
];

/** Pantallas de una tienda: el dueño ve todo; caja, solo vender y sus ventas. */
export function TiendaLayout() {
  const { me } = useAuth();
  const owner = me?.user.role === 'DUENO';
  const seller = me?.user.role === 'VENDEDOR';
  const nav = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  // En el celular las pestañas no caben: se avisa que hay más a la derecha.
  const [more, setMore] = useState(false);
  // Pedidos web nuevos: número en la pestaña y aviso sonoro en cualquier pantalla de la tienda.
  const summary = useApiGet<OnlineOrdersSummaryDto>(seller ? null : '/store-orders/resumen');
  useLiveReload(LIVE, () => summary.reload());
  const nuevos = summary.data?.nuevos ?? 0;
  // Apartados pedidos desde la tienda online que esperan confirmación.
  const apartados = summary.data?.apartados ?? 0;
  useNewOrderAlert(nuevos + apartados);
  const measure = useCallback(() => {
    const n = nav.current;
    if (n) setMore(n.scrollLeft + n.clientWidth < n.scrollWidth - 8);
  }, []);
  useEffect(() => {
    nav.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    measure();
  }, [pathname, measure]);
  useEffect(() => {
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);

  return (
    <AppShell title="Tienda">
      <div className="relative z-30 [@media(min-height:560px)]:sticky [@media(min-height:560px)]:top-[57px]">
        <nav
          ref={nav}
          onScroll={measure}
          className="flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border-b border-slate-800 bg-slate-950 px-4 py-2"
          aria-label="Secciones de la tienda"
        >
          {(seller
            ? [{ to: '/tienda/vendedor', label: 'Vender', Icon: ShoppingCart, end: true }]
            : TABS.filter((t) => owner || !t.ownerOnly)
          ).map(({ to, label, Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `${isActive ? 'btn-selected' : 'btn-secondary'} shrink-0 text-base`
              }
            >
              <Icon className={ic} aria-hidden />
              {label}
              <Badge
                n={to === '/tienda/pedidos' ? nuevos : to === '/tienda/apartados' ? apartados : 0}
              />
            </NavLink>
          ))}
        </nav>
        {more && (
          <button
            type="button"
            aria-label="Ver más secciones"
            className="absolute inset-y-0 right-0 flex w-14 items-center justify-end bg-gradient-to-l from-slate-950 via-slate-950/90 to-transparent pr-2"
            onClick={() => nav.current?.scrollBy({ left: 220, behavior: 'smooth' })}
          >
            <ChevronRight className="h-6 w-6 text-slate-200" aria-hidden />
          </button>
        )}
      </div>
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5">
        <Outlet />
      </div>
    </AppShell>
  );
}

/** Número de pendientes junto a la pestaña (pedidos web o apartados por confirmar). */
function Badge({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <span className="ml-1 flex h-6 min-w-6 animate-pulse items-center justify-center rounded-full bg-amber-400 px-1 text-sm font-extrabold text-slate-950">
      {n}
    </span>
  );
}

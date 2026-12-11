import {
  ArrowLeft,
  Bike,
  BookOpen,
  ChefHat,
  ChevronRight,
  Contact,
  Flame,
  LayoutGrid,
  type LucideIcon,
  QrCode,
  ReceiptText,
  Settings2,
  Smartphone,
  Users,
} from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { AppShell } from '@/components/AppShell';
import { ic } from '@/lib/icon';
import { EnableAlerts } from '@/components/EnableAlerts';
import { useAlerts } from '@/hooks/useAlerts';

interface Section {
  to: string;
  label: string;
  /** Qué hay adentro, en una línea (tarjeta de la portada). */
  hint: string;
  Icon: LucideIcon;
  restaurantOnly?: boolean;
}

const SECTIONS: Section[] = [
  {
    to: '/admin/menu',
    label: 'Menú',
    hint: 'Platos, categorías, precios y fotos',
    Icon: BookOpen,
    restaurantOnly: true,
  },
  {
    to: '/admin/estaciones',
    label: 'Estaciones',
    hint: 'Dónde se prepara cada plato',
    Icon: Flame,
    restaurantOnly: true,
  },
  {
    to: '/admin/mesas',
    label: 'Mesas',
    hint: 'Mesas, códigos QR y carteles',
    Icon: QrCode,
    restaurantOnly: true,
  },
  {
    to: '/admin/cocina',
    label: 'Cocina',
    hint: 'Ingredientes, compras y conteos',
    Icon: ChefHat,
    restaurantOnly: true,
  },
  { to: '/admin/usuarios', label: 'Usuarios', hint: 'Tu personal, roles y PIN', Icon: Users },
  {
    to: '/admin/dispositivos',
    label: 'Dispositivos',
    hint: 'Tablets y celulares vinculados',
    Icon: Smartphone,
  },
  {
    to: '/admin/clientes',
    label: 'Clientes',
    hint: 'Datos de clientes y privacidad',
    Icon: Contact,
  },
  {
    to: '/admin/pedidos-online',
    label: 'Pedidos online',
    hint: 'Pedidos por la web y delivery',
    Icon: Bike,
    restaurantOnly: true,
  },
  {
    to: '/admin/ajustes',
    label: 'Ajustes',
    hint: 'Datos del negocio, impuestos y estilo',
    Icon: Settings2,
  },
  {
    to: '/admin/sri',
    label: 'Facturación SRI',
    hint: 'Firma electrónica y comprobantes',
    Icon: ReceiptText,
  },
];

function useSections() {
  const { me } = useAuth();
  // Una tienda no tiene menú, estaciones ni mesas: solo lo común a cualquier negocio.
  const store = me?.restaurant.businessType === 'TIENDA';
  return { store, sections: SECTIONS.filter((s) => !store || !s.restaurantOnly) };
}

/** Portada de Administración: una tarjeta por sección, con su ícono y qué hay adentro. */
export function AdminHome() {
  const { sections } = useSections();
  const alerts = useAlerts();
  return (
    <>
      <h1 className="sr-only">Administración</h1>
      {alerts.pending && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-2xl bg-slate-900 p-4 ring-1 ring-slate-800">
          <p className="min-w-0 flex-1 text-slate-300">
            Recibe en este celular un aviso por cada pedido online, aunque doGui esté cerrado.
          </p>
          <EnableAlerts />
        </div>
      )}
      {/* Celular: 2 columnas con la tarjeta en vertical. Desde tablet: ícono al lado del texto. */}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {sections.map(({ to, label, hint, Icon }) => (
          <li key={to}>
            <Link
              to={to}
              className="group flex h-full min-h-[5.5rem] flex-col items-start gap-3 rounded-2xl bg-slate-900 p-4 ring-1 ring-slate-800 transition-[background-color,box-shadow,transform] duration-150 hover:bg-slate-800/80 hover:ring-slate-700 active:scale-[0.98] sm:flex-row sm:items-center sm:gap-4"
            >
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand-700/15 text-brand-300 ring-1 ring-brand-700/30">
                <Icon className="h-6 w-6" aria-hidden />
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-lg font-bold leading-tight text-slate-100">{label}</span>
                <span className="text-sm leading-snug text-slate-400">{hint}</span>
              </span>
              <ChevronRight
                className="hidden h-5 w-5 shrink-0 text-slate-500 transition-transform duration-150 group-hover:translate-x-0.5 sm:block"
                aria-hidden
              />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

export function AdminLayout() {
  const { store, sections } = useSections();
  const { pathname } = useLocation();
  const home = pathname.replace(/\/$/, '') === '/admin';
  const nav = useRef<HTMLElement>(null);
  // En el celular la barra se desliza de lado: deja a la vista la sección abierta.
  useEffect(() => {
    const el = nav.current?.querySelector<HTMLElement>('[aria-current="page"]');
    const bar = nav.current;
    if (!el || !bar) return;
    const a = el.getBoundingClientRect();
    const b = bar.getBoundingClientRect();
    bar.scrollLeft += a.left - b.left - (b.width - a.width) / 2;
  }, [pathname]);
  return (
    <AppShell title="Administración">
      <nav
        ref={nav}
        className="z-30 flex [@media(min-height:560px)]:sticky [@media(min-height:560px)]:top-[57px] gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border-b border-slate-800 bg-slate-950 px-4 py-2"
        aria-label="Secciones de administración"
      >
        {home ? (
          <NavLink to={store ? '/tienda' : '/panel'} className="btn-secondary shrink-0 text-base">
            <ArrowLeft className={ic} aria-hidden /> {store ? 'Tienda' : 'Panel'}
          </NavLink>
        ) : (
          <>
            <NavLink to="/admin" end className="btn-secondary shrink-0 text-base">
              <LayoutGrid className={ic} aria-hidden /> Todo
            </NavLink>
            {sections.map((s) => (
              <NavLink
                key={s.to}
                to={s.to}
                className={({ isActive }) =>
                  `${isActive ? 'btn-selected' : 'btn-secondary'} shrink-0 text-base`
                }
              >
                {s.label}
              </NavLink>
            ))}
          </>
        )}
      </nav>
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-5">
        <Outlet />
      </div>
    </AppShell>
  );
}

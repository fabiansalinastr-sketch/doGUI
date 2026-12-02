import { ArrowLeft } from 'lucide-react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { AppShell } from '@/components/AppShell';
import { ic } from '@/lib/icon';

const TABS = [
  { to: '/admin/menu', label: 'Menú', restaurantOnly: true },
  { to: '/admin/estaciones', label: 'Estaciones', restaurantOnly: true },
  { to: '/admin/mesas', label: 'Mesas', restaurantOnly: true },
  { to: '/admin/cocina', label: 'Cocina', restaurantOnly: true },
  { to: '/admin/usuarios', label: 'Usuarios' },
  { to: '/admin/dispositivos', label: 'Dispositivos' },
  { to: '/admin/clientes', label: 'Clientes' },
  { to: '/admin/pedidos-online', label: 'Pedidos online', restaurantOnly: true },
  { to: '/admin/ajustes', label: 'Ajustes' },
  { to: '/admin/sri', label: 'Facturación SRI' },
];

export function AdminLayout() {
  const { me } = useAuth();
  // Una tienda no tiene menú, estaciones ni mesas: solo lo común a cualquier negocio.
  const store = me?.restaurant.businessType === 'TIENDA';
  const tabs = TABS.filter((t) => !store || !t.restaurantOnly);
  return (
    <AppShell title="Administración">
      <nav
        className="z-30 flex [@media(min-height:560px)]:sticky [@media(min-height:560px)]:top-[57px] gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border-b border-slate-800 bg-slate-950 px-4 py-2"
        aria-label="Secciones de administración"
      >
        <NavLink to={store ? '/tienda' : '/panel'} className="btn-secondary shrink-0 text-base">
          <ArrowLeft className={ic} aria-hidden /> {store ? 'Tienda' : 'Panel'}
        </NavLink>
        {tabs.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            className={({ isActive }) =>
              `${isActive ? 'btn-selected' : 'btn-secondary'} shrink-0 text-base`
            }
          >
            {t.label}
          </NavLink>
        ))}
      </nav>
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-5">
        <Outlet />
      </div>
    </AppShell>
  );
}

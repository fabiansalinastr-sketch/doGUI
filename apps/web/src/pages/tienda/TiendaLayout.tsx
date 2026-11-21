import { Boxes, LayoutDashboard, PackagePlus, Settings2, Users } from 'lucide-react';
import { NavLink, Outlet } from 'react-router-dom';
import { AppShell } from '@/components/AppShell';
import { ic } from '@/lib/icon';

const TABS = [
  { to: '/tienda', label: 'Resumen', Icon: LayoutDashboard, end: true },
  { to: '/tienda/productos', label: 'Productos', Icon: Boxes },
  { to: '/tienda/entrada', label: 'Entrada de mercadería', Icon: PackagePlus },
  { to: '/admin/usuarios', label: 'Usuarios', Icon: Users },
  { to: '/admin/ajustes', label: 'Ajustes', Icon: Settings2 },
];

/** Pantallas del dueño de una tienda: inventario, productos y administración común. */
export function TiendaLayout() {
  return (
    <AppShell title="Tienda">
      <nav
        className="z-30 flex [@media(min-height:560px)]:sticky [@media(min-height:560px)]:top-[57px] gap-2 overflow-x-auto border-b border-slate-800 bg-slate-950 px-4 py-2"
        aria-label="Secciones de la tienda"
      >
        {TABS.map(({ to, label, Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `${isActive ? 'btn-primary' : 'btn-secondary'} shrink-0 text-base`
            }
          >
            <Icon className={ic} aria-hidden />
            {label}
          </NavLink>
        ))}
      </nav>
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5">
        <Outlet />
      </div>
    </AppShell>
  );
}

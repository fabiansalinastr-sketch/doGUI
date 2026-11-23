import {
  Boxes,
  Globe,
  QrCode,
  LayoutDashboard,
  PackagePlus,
  ReceiptText,
  Settings2,
  ShoppingCart,
  Users,
} from 'lucide-react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { AppShell } from '@/components/AppShell';
import { ic } from '@/lib/icon';

const TABS = [
  { to: '/tienda', label: 'Resumen', Icon: LayoutDashboard, end: true, ownerOnly: true },
  { to: '/tienda/vender', label: 'Vender', Icon: ShoppingCart },
  { to: '/tienda/ventas', label: 'Ventas', Icon: ReceiptText },
  { to: '/tienda/pedidos', label: 'Pedidos web', Icon: Globe },
  { to: '/tienda/productos', label: 'Productos', Icon: Boxes, ownerOnly: true },
  { to: '/tienda/entrada', label: 'Entrada de mercadería', Icon: PackagePlus, ownerOnly: true },
  { to: '/tienda/online', label: 'Tienda online', Icon: QrCode, ownerOnly: true },
  { to: '/admin/usuarios', label: 'Usuarios', Icon: Users, ownerOnly: true },
  { to: '/admin/ajustes', label: 'Ajustes', Icon: Settings2, ownerOnly: true },
];

/** Pantallas de una tienda: el dueño ve todo; caja, solo vender y sus ventas. */
export function TiendaLayout() {
  const { me } = useAuth();
  const owner = me?.user.role === 'DUENO';
  return (
    <AppShell title="Tienda">
      <nav
        className="z-30 flex [@media(min-height:560px)]:sticky [@media(min-height:560px)]:top-[57px] gap-2 overflow-x-auto border-b border-slate-800 bg-slate-950 px-4 py-2"
        aria-label="Secciones de la tienda"
      >
        {TABS.filter((t) => owner || !t.ownerOnly).map(({ to, label, Icon, end }) => (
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

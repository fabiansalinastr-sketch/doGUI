import { ShoppingBag } from 'lucide-react';
import { plural, SocketEvents, type WebOrdersSummaryDto } from '@dogui/shared';
import { NavLink } from 'react-router-dom';
import { useApiGet } from '@/hooks/useApi';
import { useLiveReload } from '@/hooks/useLiveReload';
import { useNewOrderAlert } from '@/hooks/useNewOrderAlert';

const LIVE = [SocketEvents.WEB_ORDERS_CHANGED] as const;

/**
 * Acceso a los pedidos online del restaurante desde cualquier pantalla del personal, con la
 * cantidad de pedidos nuevos. Solo aparece si la carta online está abierta o hay pedidos.
 */
export function WebOrdersButton() {
  const s = useApiGet<WebOrdersSummaryDto>('/web-orders/resumen');
  useLiveReload(LIVE, () => s.reload());
  const d = s.data;
  // Suena en cualquier pantalla del personal cuando llega un pedido online.
  useNewOrderAlert(d?.nuevos ?? 0);
  if (!d || (!d.enabled && d.abiertos === 0)) return null;
  return (
    <NavLink
      to="/pedidos-web"
      className={({ isActive }) =>
        `${isActive ? 'btn-selected' : 'btn-secondary'} relative px-3 text-base`
      }
      aria-label={`Pedidos online${d.nuevos ? `: ${plural(d.nuevos, 'nuevo', 'nuevos')}` : ''}`}
      title="Pedidos online"
    >
      <ShoppingBag className="h-5 w-5" aria-hidden />
      <span className="hidden md:inline">Pedidos online</span>
      {d.nuevos > 0 && (
        <span className="absolute -right-1.5 -top-1.5 flex h-6 min-w-6 animate-pulse items-center justify-center rounded-full bg-amber-400 px-1 text-sm font-extrabold text-slate-950">
          {d.nuevos}
        </span>
      )}
    </NavLink>
  );
}

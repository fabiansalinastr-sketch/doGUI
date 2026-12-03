import { Bike, LocateFixed, MapPin, UserPlus } from 'lucide-react';
import {
  type DeliveryOverviewDto,
  type DriverDto,
  formatCents,
  plural,
  SocketEvents,
  type StoreOrderDto,
  WEB_ORDER_STAGE_LABELS,
  type WebOrderDto,
} from '@dogui/shared';
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { DeliveryZonesEditor } from '@/components/DeliveryZonesEditor';
import { DeliveryReport } from './DeliveryReport';
import { ErrorText, Select } from '@/components/ui';
import { useAction, useApiGet } from '@/hooks/useApi';
import { useLiveReload } from '@/hooks/useLiveReload';
import { apiFetch } from '@/lib/api';
import { ic } from '@/lib/icon';

/** Lo que cambia entre la tienda y el restaurante (rutas, textos y eventos en vivo). */
const KIND = {
  TIENDA: {
    ordersPath: '/store-orders',
    assignPath: (id: string) => `/store-orders/${id}/driver`,
    ordersLink: '/tienda/pedidos',
    ordersLabel: 'Pedidos web',
    settingsLink: '/tienda/online',
    settingsLabel: 'Tienda online',
    live: [SocketEvents.STORE_ORDERS_CHANGED],
  },
  RESTAURANTE: {
    ordersPath: '/web-orders',
    assignPath: (id: string) => `/web-orders/${id}/driver`,
    ordersLink: '/pedidos-web',
    ordersLabel: 'Pedidos online',
    settingsLink: '/admin/pedidos-online',
    settingsLabel: 'Administración → Pedidos online',
    // La cocina avisa con eventos de pedidos: así «en cocina» pasa a «listo» solo.
    live: [
      SocketEvents.WEB_ORDERS_CHANGED,
      SocketEvents.ORDER_UPDATED,
      SocketEvents.TABLES_CHANGED,
    ],
  },
} as const;

/** Envío esperando repartidor, igual para los dos tipos de negocio. */
interface ToAssign {
  id: string;
  number: number;
  customerName: string;
  zoneName: string | null;
  address: string | null;
  /** Restaurante: si la cocina ya terminó. */
  stage: string | null;
}

function toAssignOf(kind: 'TIENDA' | 'RESTAURANTE', rows: unknown[]): ToAssign[] {
  if (kind === 'TIENDA') {
    return (rows as StoreOrderDto[])
      .filter(
        (o) =>
          o.delivery === 'ENVIO' &&
          !o.driverId &&
          (o.status === 'CONFIRMADO' || o.status === 'LISTO'),
      )
      .map((o) => ({ ...o, stage: null }));
  }
  return (rows as WebOrderDto[])
    .filter((o) => o.delivery === 'ENVIO' && !o.driverId && o.status === 'ACEPTADO')
    .map((o) => ({
      ...o,
      stage: o.stage === 'LISTO' ? 'Listo para salir' : WEB_ORDER_STAGE_LABELS[o.stage],
    }));
}

/**
 * Delivery de la tienda en un solo lugar: cómo va el reparto, cada repartidor (en camino,
 * entregas de hoy, efectivo por rendir, si comparte su ubicación), envíos por asignar y zonas.
 */
export function DeliveryPage({ kind = 'TIENDA' }: { kind?: 'TIENDA' | 'RESTAURANTE' }) {
  const k = KIND[kind];
  const { me } = useAuth();
  const owner = me?.user.role === 'DUENO';
  const ov = useApiGet<DeliveryOverviewDto>('/delivery/overview');
  const orders = useApiGet<unknown[]>(k.ordersPath);
  const drivers = useApiGet<DriverDto[]>('/delivery/drivers');
  const action = useAction();
  // La ubicación también se refresca sola cada 30 s (el celular la envía sin avisar).
  useLiveReload(k.live, () => {
    void ov.reload();
    void orders.reload();
  });

  useEffect(() => {
    const t = window.setInterval(() => void ov.reload(), 30_000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function assign(id: string, driverId: string) {
    const ok = await action.run(() =>
      apiFetch(k.assignPath(id), {
        method: 'POST',
        body: { driverId: driverId || null },
      }),
    );
    if (ok) {
      await Promise.all([ov.reload(), orders.reload()]);
    }
  }

  const d = ov.data;
  const myId = me?.user.id;
  const toAssign = toAssignOf(kind, orders.data ?? []);
  // Pedidos que la persona se asignó a sí misma y siguen abiertos.
  const mine = ((orders.data ?? []) as { driverId: string | null; status: string }[]).filter(
    (o) =>
      !!myId &&
      o.driverId === myId &&
      o.status !== 'ENTREGADO' &&
      o.status !== 'CANCELADO' &&
      o.status !== 'NUEVO',
  ).length;
  const cards = d
    ? [
        { label: 'Por asignar', value: String(d.unassigned), warn: d.unassigned > 0 },
        { label: 'En camino', value: String(d.onRoad) },
        { label: 'Entregados hoy', value: String(d.deliveredToday) },
        {
          label: 'Por rendir en caja',
          value: formatCents(d.pendingCashCents),
          warn: d.pendingCashCents > 0,
        },
      ]
    : [];

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="mr-auto text-2xl font-bold">Delivery</h2>
        <Link to={k.ordersLink} className="btn-secondary text-base">
          Ver {k.ordersLabel.toLowerCase()}
        </Link>
      </div>
      <ErrorText>{action.error ?? ov.error}</ErrorText>

      {d && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {cards.map((c) => (
            <div
              key={c.label}
              className={`rounded-2xl p-4 ${c.warn ? 'bg-amber-950/50 ring-1 ring-amber-700' : 'bg-slate-900'}`}
            >
              <p className="text-sm font-semibold text-slate-400">{c.label}</p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums">{c.value}</p>
            </div>
          ))}
        </div>
      )}
      {d && (!d.onlineEnabled || !d.envioEnabled) && (
        <p className="rounded-xl bg-amber-950/50 px-4 py-3 text-amber-100 ring-1 ring-amber-700">
          <strong className="block">
            {!d.onlineEnabled
              ? 'Los pedidos online están cerrados.'
              : 'El envío a domicilio está apagado: tus clientes solo pueden retirar en el local.'}
          </strong>
          Los repartidores solo reciben pedidos a domicilio.{' '}
          {owner ? (
            <Link to={k.settingsLink} className="font-semibold underline">
              Actívalo en {k.settingsLabel}
            </Link>
          ) : (
            'Pídele al dueño que lo active.'
          )}
          .
        </p>
      )}
      {mine > 0 && (
        <p className="flex flex-wrap items-center gap-3 rounded-xl bg-emerald-950/40 px-4 py-3 text-emerald-100 ring-1 ring-emerald-800">
          <Bike className={ic} aria-hidden />
          <span className="mr-auto">
            Llevas {plural(mine, 'pedido', 'pedidos')}: marca la salida y la entrega desde tus
            entregas.
          </span>
          <Link to="/reparto" className="btn-secondary text-base">
            Abrir mis entregas
          </Link>
        </p>
      )}
      {d && d.toConfirm > 0 && (
        <p className="rounded-xl bg-sky-950/50 px-4 py-3 text-sky-100 ring-1 ring-sky-800">
          {d.toConfirm} pedido{d.toConfirm === 1 ? '' : 's'} con envío esperando confirmación en{' '}
          <Link to={k.ordersLink} className="font-semibold underline">
            {k.ordersLabel}
          </Link>
          .
        </p>
      )}

      <section className="flex flex-col gap-3 rounded-2xl bg-slate-900 p-5">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="mr-auto text-xl font-bold">Repartidores</h3>
          {owner && (
            <Link to="/admin/usuarios" className="btn-secondary text-base">
              <UserPlus className={ic} aria-hidden /> Agregar repartidor
            </Link>
          )}
        </div>
        {d && d.drivers.length === 0 && (
          <p className="text-slate-400">
            Aún no tienes repartidores. Créalos en Usuarios con el rol «Repartidor»: entran con su
            PIN en su celular y ven solo sus entregas. Mientras tanto, elige «Lo llevo yo» en el
            envío y llévalo tú.
          </p>
        )}
        <ul className="flex flex-col gap-2">
          {d?.drivers.map((r) => (
            <li
              key={r.id}
              className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-slate-950/60 px-4 py-3"
            >
              <span className="flex min-w-40 flex-1 items-center gap-2 font-semibold">
                <Bike className="h-5 w-5 text-brand-400" aria-hidden /> {r.name}
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-sm font-bold ${r.onRoad ? 'bg-emerald-600 text-white' : r.waiting ? 'bg-sky-700 text-white' : 'bg-slate-700 text-slate-200'}`}
              >
                {r.onRoad
                  ? `En camino (${r.onRoad})`
                  : r.waiting
                    ? `Por salir (${r.waiting})`
                    : 'Libre'}
              </span>
              <span className="text-sm text-slate-300">Hoy: {r.deliveredToday} entregas</span>
              {r.pendingCashCents > 0 && (
                <span className="text-sm font-semibold text-amber-200">
                  Por rendir {formatCents(r.pendingCashCents)}
                </span>
              )}
              <span className="flex items-center gap-1 text-sm text-slate-400">
                <LocateFixed className="h-4 w-4" aria-hidden />
                {r.locationAgeSec === null
                  ? 'Sin ubicación'
                  : r.locationAgeSec < 90
                    ? 'Ubicación en vivo'
                    : `Ubicación hace ${Math.round(r.locationAgeSec / 60)} min`}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-3 rounded-2xl bg-slate-900 p-5">
        <h3 className="text-xl font-bold">Envíos por asignar</h3>
        {orders.data && toAssign.length === 0 && (
          <p className="text-slate-400">Todos los envíos confirmados tienen repartidor.</p>
        )}
        <ul className="flex flex-col gap-2">
          {toAssign.map((o) => (
            <li
              key={o.id}
              className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-slate-950/60 px-4 py-3"
            >
              <span className="text-lg font-extrabold">#{o.number}</span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">
                  {o.customerName}
                  {o.stage && (
                    <span className="ml-2 rounded-full bg-slate-700 px-2 py-0.5 text-xs font-bold">
                      {o.stage}
                    </span>
                  )}
                </span>
                <span className="flex items-start gap-1 text-sm text-slate-400">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                  {o.zoneName ? `${o.zoneName} · ` : ''}
                  {o.address}
                </span>
              </span>
              <Select
                value=""
                disabled={action.busy || !myId}
                onChange={(e) => void assign(o.id, e.target.value)}
                aria-label={`Repartidor del pedido #${o.number}`}
                className="w-auto min-w-48"
              >
                <option value="">Asignar repartidor…</option>
                {myId && <option value={myId}>Lo llevo yo</option>}
                {(drivers.data ?? [])
                  .filter((x) => x.id !== myId)
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
              </Select>
            </li>
          ))}
        </ul>
      </section>

      {owner && <DeliveryReport restaurant={kind === 'RESTAURANTE'} />}

      {owner && (
        <>
          <DeliveryZonesEditor />
          <p className="text-sm text-slate-400">
            El costo sin zonas, la compra mínima, el envío gratis y el horario se configuran en{' '}
            <Link to={k.settingsLink} className="underline">
              {k.settingsLabel}
            </Link>
            .
          </p>
        </>
      )}
    </>
  );
}

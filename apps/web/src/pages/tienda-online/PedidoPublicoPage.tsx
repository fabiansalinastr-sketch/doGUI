import { Check, MessageCircle, Store } from 'lucide-react';
import {
  formatCents,
  type PublicStoreOrderDto,
  STORE_ORDER_STATUS_LABELS,
  type StoreOrderStatus,
} from '@dogui/shared';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { errorMessage } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';

// El mapa (y su librería) se descarga solo cuando el pedido va en camino.
const LiveMap = lazy(() => import('@/components/LiveMap'));

/** Seguimiento del pedido por su enlace privado: estado, detalle, datos de pago y WhatsApp. */
export function PedidoPublicoPage() {
  const { slug = '', token = '' } = useParams<{ slug: string; token: string }>();
  const [o, setO] = useState<PublicStoreOrderDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    apiFetch<PublicStoreOrderDto>(`/tienda-publica/pedido/${encodeURIComponent(token)}`, {
      auth: false,
    })
      .then((r) => {
        setO(r);
        document.title = `Pedido #${r.number} · ${r.store.name}`;
      })
      .catch((e: unknown) => setError(errorMessage(e)));
  }, [token]);
  const onRoad = o?.status === 'ENVIADO';
  const closed = o?.status === 'ENTREGADO' || o?.status === 'CANCELADO';
  useEffect(() => {
    load();
    if (closed) return;
    // En camino se actualiza seguido para mover al repartidor en el mapa.
    const t = window.setInterval(load, onRoad ? 10_000 : 30_000);
    return () => window.clearInterval(t);
  }, [load, onRoad, closed]);

  if (error) return <p className="p-8 text-center text-slate-600">{error}</p>;
  if (!o) return <p className="p-8 text-center text-slate-500">Cargando tu pedido…</p>;

  const steps: StoreOrderStatus[] =
    o.delivery === 'ENVIO'
      ? ['NUEVO', 'CONFIRMADO', 'ENVIADO', 'ENTREGADO']
      : ['NUEVO', 'CONFIRMADO', 'LISTO', 'ENTREGADO'];
  const at = steps.indexOf(o.status);
  const waText = encodeURIComponent(`Hola, hice el pedido #${o.number} en ${o.store.name}.`);

  return (
    <div className="min-h-screen bg-[#f7f7f5] px-4 py-6 text-[#14213d]">
      <main className="mx-auto flex max-w-xl flex-col gap-4">
        <header className="text-center">
          <p className="text-sm font-bold uppercase tracking-wider text-slate-500">
            {o.store.name}
          </p>
          <h1 className="text-3xl font-extrabold">Pedido #{o.number}</h1>
          <p className="text-slate-500">
            Hola, {o.customerName}. Guarda esta página para ver cómo va tu pedido.
          </p>
        </header>

        {o.status === 'CANCELADO' ? (
          <section className="rounded-2xl bg-red-50 p-4 text-red-800 ring-1 ring-red-200">
            <p className="font-extrabold">Pedido cancelado</p>
            {o.cancelReason && <p>{o.cancelReason}</p>}
          </section>
        ) : (
          <ol className="flex flex-col gap-0 rounded-2xl bg-white p-4 ring-1 ring-black/5">
            {steps.map((s, i) => (
              <li key={s} className="flex items-center gap-3 py-2">
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-bold ${i <= at ? 'bg-[#ef6210] text-white' : 'bg-slate-100 text-slate-400'}`}
                >
                  {i < at || (i === at && s === 'ENTREGADO') ? (
                    <Check className="h-4 w-4" aria-hidden />
                  ) : (
                    i + 1
                  )}
                </span>
                <span
                  className={
                    i === at ? 'font-extrabold' : i < at ? 'text-slate-600' : 'text-slate-400'
                  }
                >
                  {s === 'NUEVO'
                    ? 'Recibido, esperando confirmación'
                    : STORE_ORDER_STATUS_LABELS[s]}
                </span>
              </li>
            ))}
          </ol>
        )}

        {o.status === 'ENVIADO' && o.driverName && (
          <p className="rounded-2xl bg-white p-4 font-semibold ring-1 ring-black/5">
            🛵 {o.driverName} va en camino con tu pedido.
          </p>
        )}
        {o.status === 'ENVIADO' && (o.driverLocation || o.destination) && (
          <Suspense
            fallback={<div className="h-72 animate-pulse rounded-2xl bg-slate-200" aria-hidden />}
          >
            <LiveMap driver={o.driverLocation} destination={o.destination} />
          </Suspense>
        )}

        {o.payment === 'TRANSFERENCIA' &&
          !o.paid &&
          o.status !== 'CANCELADO' &&
          o.store.pagoInfo && (
            <section className="rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200">
              <p className="font-extrabold">Datos para transferir {formatCents(o.totalCents)}</p>
              <p className="whitespace-pre-line text-slate-700">{o.store.pagoInfo}</p>
              <p className="mt-2 text-sm text-slate-600">
                Envía la foto del comprobante por WhatsApp con tu número de pedido.
              </p>
            </section>
          )}
        {o.paid && (
          <p className="rounded-2xl bg-emerald-50 p-4 font-bold text-emerald-800 ring-1 ring-emerald-200">
            Pago recibido. ¡Gracias!
          </p>
        )}

        <section className="flex flex-col gap-2 rounded-2xl bg-white p-4 ring-1 ring-black/5">
          {o.items.map((i, k) => (
            <div key={k} className="flex justify-between gap-3">
              <span>
                {i.quantity} × {i.productName}{' '}
                <span className="text-slate-500">{i.variantLabel}</span>
              </span>
              <span className="shrink-0 tabular-nums">
                {formatCents(i.unitPriceCents * i.quantity)}
              </span>
            </div>
          ))}
          {o.shippingCents > 0 && (
            <div className="flex justify-between text-slate-600">
              <span>Envío{o.zoneName ? ` · ${o.zoneName}` : ''}</span>
              <span className="tabular-nums">{formatCents(o.shippingCents)}</span>
            </div>
          )}
          <div className="flex justify-between border-t border-black/5 pt-2 text-lg font-extrabold">
            <span>Total</span>
            <span className="tabular-nums">{formatCents(o.totalCents)}</span>
          </div>
          <p className="text-sm text-slate-500">
            {o.delivery === 'ENVIO'
              ? 'Envío a domicilio'
              : `Retiro en la tienda${o.store.address ? ` · ${o.store.address}` : ''}`}
            {' · '}
            {o.payment === 'TRANSFERENCIA' ? 'Pago por transferencia' : 'Pago al recibir'}
          </p>
        </section>

        <div className="flex flex-col gap-2">
          {o.store.whatsapp && (
            <a
              href={`https://wa.me/${o.store.whatsapp}?text=${waText}`}
              target="_blank"
              rel="noreferrer"
              className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-[#25d366] text-lg font-extrabold text-white"
            >
              <MessageCircle className="h-5 w-5" aria-hidden /> Escribir a la tienda
            </a>
          )}
          <Link
            to={`/t/${slug}`}
            className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-white font-bold ring-1 ring-black/10"
          >
            <Store className="h-5 w-5" aria-hidden /> Seguir viendo la tienda
          </Link>
        </div>
      </main>
    </div>
  );
}

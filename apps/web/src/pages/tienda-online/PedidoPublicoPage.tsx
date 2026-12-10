import { Bike, Check, MessageCircle, Store } from 'lucide-react';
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
import { Shell } from '@/pages/carta/CartaPage';
import { OrderProofUpload } from '@/components/OrderProofUpload';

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

  if (error)
    return (
      <Shell>
        <p className="p-8 text-center text-carta-muted">{error}</p>
      </Shell>
    );
  if (!o)
    return (
      <Shell>
        <p className="p-8 text-center text-carta-muted">Cargando tu pedido…</p>
      </Shell>
    );

  const steps: StoreOrderStatus[] =
    o.delivery === 'ENVIO'
      ? ['NUEVO', 'CONFIRMADO', 'ENVIADO', 'ENTREGADO']
      : ['NUEVO', 'CONFIRMADO', 'LISTO', 'ENTREGADO'];
  const at = steps.indexOf(o.status);
  const waText = encodeURIComponent(`Hola, hice el pedido #${o.number} en ${o.store.name}.`);

  return (
    <Shell carta={o.store}>
      <main className="mx-auto flex max-w-xl flex-col gap-4 px-4 py-6">
        <header className="text-center">
          <p className="text-sm font-bold uppercase tracking-[0.14em] text-carta-accent-text">
            {o.store.name}
          </p>
          <h1 className="carta-heading text-3xl font-extrabold">Pedido #{o.number}</h1>
          <p className="text-carta-muted">
            Hola, {o.customerName}. Guarda esta página para ver cómo va tu pedido.
          </p>
        </header>

        {o.status === 'CANCELADO' ? (
          <section className="rounded-2xl bg-red-500/15 p-4 text-red-400 ring-1 ring-inset ring-red-500/30">
            <p className="font-extrabold">Pedido cancelado</p>
            {o.cancelReason && <p>{o.cancelReason}</p>}
          </section>
        ) : (
          <ol className="carta-card flex flex-col gap-0 rounded-2xl bg-carta-card p-4 ring-1 ring-inset ring-carta-line/[0.06]">
            {steps.map((s, i) => (
              <li key={s} className="flex items-center gap-3 py-2">
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-bold ${i <= at ? 'bg-carta-accent text-carta-on-accent' : 'bg-carta-line/[0.08] text-carta-faint'}`}
                >
                  {i < at || (i === at && s === 'ENTREGADO') ? (
                    <Check className="h-4 w-4" aria-hidden />
                  ) : (
                    i + 1
                  )}
                </span>
                <span
                  className={
                    i === at ? 'font-extrabold' : i < at ? 'text-carta-muted' : 'text-carta-faint'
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
          <p className="carta-card rounded-2xl bg-carta-card p-4 font-semibold ring-1 ring-inset ring-carta-line/[0.06]">
            <Bike
              className="mr-1.5 inline h-5 w-5 align-[-3px] text-carta-accent-text"
              aria-hidden
            />{' '}
            {o.driverName} va en camino con tu pedido.
          </p>
        )}
        {o.status === 'ENVIADO' && (o.driverLocation || o.destination) && (
          <Suspense
            fallback={<div className="h-72 animate-pulse rounded-2xl bg-carta-photo" aria-hidden />}
          >
            <LiveMap driver={o.driverLocation} destination={o.destination} />
          </Suspense>
        )}

        {o.payment === 'TRANSFERENCIA' && !o.paid && !closed && (
          <section className="flex flex-col gap-3 rounded-2xl bg-amber-400/15 p-4 ring-1 ring-inset ring-amber-400/30">
            <p className="font-extrabold">Pago por transferencia: {formatCents(o.totalCents)}</p>
            {o.store.pagoInfo && (
              <p className="whitespace-pre-line text-carta-soft">{o.store.pagoInfo}</p>
            )}
            <p className="text-sm text-carta-muted">
              Cuando transfieras, adjunta aquí la foto del comprobante.
            </p>
            <OrderProofUpload<PublicStoreOrderDto>
              path={`/tienda-publica/pedido/${encodeURIComponent(token)}/comprobante`}
              proofAt={o.proofAt}
              onDone={setO}
              tone="carta"
            />
          </section>
        )}
        {o.paid && (
          <p className="rounded-2xl bg-emerald-500/15 p-4 font-bold text-emerald-500 ring-1 ring-inset ring-emerald-500/30">
            Pago recibido. ¡Gracias!
          </p>
        )}

        <section className="carta-card flex flex-col gap-2 rounded-2xl bg-carta-card p-4 ring-1 ring-inset ring-carta-line/[0.06]">
          {o.items.map((i, k) => (
            <div key={k} className="flex justify-between gap-3">
              <span>
                {i.quantity} × {i.productName}{' '}
                <span className="text-carta-muted">{i.variantLabel}</span>
              </span>
              <span className="shrink-0 tabular-nums">
                {formatCents(i.unitPriceCents * i.quantity)}
              </span>
            </div>
          ))}
          {o.shippingCents > 0 && (
            <div className="flex justify-between text-carta-muted">
              <span>Envío{o.zoneName ? ` · ${o.zoneName}` : ''}</span>
              <span className="tabular-nums">{formatCents(o.shippingCents)}</span>
            </div>
          )}
          <div className="flex justify-between border-t border-carta-line/10 pt-2 text-lg font-extrabold">
            <span>Total</span>
            <span className="tabular-nums">{formatCents(o.totalCents)}</span>
          </div>
          <p className="text-sm text-carta-muted">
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
            className="carta-pill flex h-12 items-center justify-center gap-2 rounded-2xl bg-carta-line/[0.06] font-bold ring-1 ring-inset ring-carta-line/10"
          >
            <Store className="h-5 w-5" aria-hidden /> Seguir viendo la tienda
          </Link>
        </div>
      </main>
    </Shell>
  );
}

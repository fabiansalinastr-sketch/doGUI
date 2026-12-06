import { Bike, Check, Gamepad2, MessageCircle, UtensilsCrossed } from 'lucide-react';
import {
  formatCents,
  type PublicWebOrderDto,
  WEB_ORDER_STAGE_LABELS,
  type WebOrderStage,
} from '@dogui/shared';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { OrderProofUpload } from '@/components/OrderProofUpload';

// El mapa (y su librería) se descarga solo cuando el pedido va en camino.
const LiveMap = lazy(() => import('@/components/LiveMap'));
// El juego de la espera, solo si el cliente lo abre.
const MemoryGame = lazy(() => import('./MemoryGame').then((m) => ({ default: m.MemoryGame })));

/** Seguimiento de un pedido a domicilio o para retirar (enlace privado, sin cuenta). */
export function PedidoWebPage() {
  const { slug = '', token = '' } = useParams<{ slug: string; token: string }>();
  const [o, setO] = useState<PublicWebOrderDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const closeGame = useCallback(() => setPlaying(false), []);

  const load = useCallback(() => {
    fetch(`/api/pedir-publico/pedido/${encodeURIComponent(token)}`)
      .then(async (r) => {
        if (!r.ok) throw new Error('No encontramos ese pedido.');
        const d = (await r.json()) as PublicWebOrderDto;
        setO(d);
        document.title = `Pedido #${d.number} · ${d.restaurant.name}`;
      })
      .catch((e: Error) => setError(e.message));
  }, [token]);

  const done = o?.stage === 'ENTREGADO' || o?.stage === 'CANCELADO';
  const onRoad = o?.stage === 'EN_CAMINO';
  useEffect(() => {
    load();
    if (done) return;
    // Más seguido mientras se prepara, y cada 10 s en camino para mover el mapa.
    const t = window.setInterval(load, onRoad ? 10_000 : 15_000);
    return () => window.clearInterval(t);
  }, [load, done, onRoad]);

  if (error && !o) return <p className="p-8 text-center text-slate-600">{error}</p>;
  if (!o) return <p className="p-8 text-center text-slate-500">Cargando tu pedido…</p>;

  const steps: WebOrderStage[] =
    o.delivery === 'ENVIO'
      ? ['RECIBIDO', 'PREPARANDO', 'EN_CAMINO', 'ENTREGADO']
      : ['RECIBIDO', 'PREPARANDO', 'LISTO', 'ENTREGADO'];
  // «Listo» en un domicilio todavía es «en preparación» hasta que sale el repartidor.
  const stage = o.delivery === 'ENVIO' && o.stage === 'LISTO' ? 'PREPARANDO' : o.stage;
  const at = steps.indexOf(stage);
  const label = (s: WebOrderStage) =>
    s === 'LISTO'
      ? 'Listo para retirar'
      : s === 'ENTREGADO' && o.delivery === 'RETIRO'
        ? 'Retirado'
        : WEB_ORDER_STAGE_LABELS[s];
  const waText = encodeURIComponent(`Hola, hice el pedido #${o.number} en ${o.restaurant.name}.`);

  return (
    <div className="min-h-dvh bg-[#f7f7f5] px-4 py-6 text-[#14213d]">
      <main className="mx-auto flex max-w-xl flex-col gap-4">
        <header className="text-center">
          <p className="text-sm font-bold uppercase tracking-wider text-slate-500">
            {o.restaurant.name}
          </p>
          <h1 className="text-3xl font-extrabold">Pedido #{o.number}</h1>
          <p className="text-slate-500">
            Hola, {o.customerName}. Guarda esta página para ver cómo va tu pedido.
          </p>
        </header>

        {o.stage === 'CANCELADO' ? (
          <section className="rounded-2xl bg-red-50 p-4 text-red-800 ring-1 ring-red-200">
            <p className="font-extrabold">Pedido cancelado</p>
            {o.cancelReason && <p>{o.cancelReason}</p>}
          </section>
        ) : (
          <ol className="flex flex-col rounded-2xl bg-white p-4 ring-1 ring-black/5">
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
                  {label(s)}
                </span>
              </li>
            ))}
          </ol>
        )}

        {o.stage === 'EN_CAMINO' && o.driverName && (
          <p className="rounded-2xl bg-white p-4 font-semibold ring-1 ring-black/5">
            <Bike className="mr-1.5 inline h-5 w-5 align-[-3px] text-[#ef6210]" aria-hidden /> {o.driverName} va en camino con tu pedido.
          </p>
        )}
        {o.stage === 'EN_CAMINO' && (o.driverLocation || o.destination) && (
          <Suspense
            fallback={<div className="h-72 animate-pulse rounded-2xl bg-slate-200" aria-hidden />}
          >
            <LiveMap driver={o.driverLocation} destination={o.destination} />
          </Suspense>
        )}

        {o.payment === 'TRANSFERENCIA' &&
          !o.paid &&
          o.stage !== 'CANCELADO' &&
          o.stage !== 'ENTREGADO' && (
            <section className="flex flex-col gap-3 rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200">
              <p className="font-extrabold">Pago por transferencia: {formatCents(o.totalCents)}</p>
              {o.restaurant.pagoInfo && (
                <p className="whitespace-pre-line text-slate-700">{o.restaurant.pagoInfo}</p>
              )}
              <p className="text-sm text-slate-600">
                Cuando transfieras, adjunta aquí la foto del comprobante.
              </p>
              <OrderProofUpload<PublicWebOrderDto>
                path={`/pedir-publico/pedido/${encodeURIComponent(token)}/comprobante`}
                proofAt={o.proofAt}
                onDone={setO}
                tone="claro"
              />
            </section>
          )}
        {o.game && !done && (
          <button
            type="button"
            onClick={() => setPlaying(true)}
            className="flex h-14 items-center gap-3 rounded-2xl bg-white px-4 text-left font-bold ring-1 ring-black/10 active:scale-[0.98]"
          >
            <Gamepad2 className="h-5 w-5 shrink-0 text-[#ef6210]" aria-hidden />
            <span className="flex-1">Juega mientras esperas</span>
            <span className="text-sm font-semibold text-slate-500">2 min</span>
          </button>
        )}
        {playing && o.game && (
          <Suspense fallback={null}>
            <MemoryGame game={o.game} businessName={o.restaurant.name} onClose={closeGame} />
          </Suspense>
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
                {i.quantity} × {i.dishName}
                {i.options && <span className="text-slate-500"> ({i.options})</span>}
                {i.notes && <span className="block text-sm text-slate-500">{i.notes}</span>}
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
            <span>Total a pagar</span>
            <span className="tabular-nums">{formatCents(o.totalCents)}</span>
          </div>
          {o.totalCents > o.subtotalCents + o.shippingCents && (
            <p className="text-right text-sm text-slate-500">Incluye impuestos y servicio.</p>
          )}
          <p className="text-sm text-slate-500">
            {o.delivery === 'ENVIO'
              ? 'A domicilio'
              : `Retiro en el local${o.restaurant.address ? ` · ${o.restaurant.address}` : ''}`}
            {' · '}
            {o.payment === 'TRANSFERENCIA' ? 'Pago por transferencia' : 'Pago al recibir'}
          </p>
        </section>

        <div className="flex flex-col gap-2">
          {o.restaurant.whatsapp && (
            <a
              href={`https://wa.me/${o.restaurant.whatsapp}?text=${waText}`}
              target="_blank"
              rel="noreferrer"
              className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-[#25d366] text-lg font-extrabold text-white"
            >
              <MessageCircle className="h-5 w-5" aria-hidden /> Escribir al restaurante
            </a>
          )}
          <Link
            to={`/pedir/${slug}`}
            className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-white font-bold ring-1 ring-black/10"
          >
            <UtensilsCrossed className="h-5 w-5" aria-hidden /> Volver a la carta
          </Link>
        </div>
      </main>
    </div>
  );
}

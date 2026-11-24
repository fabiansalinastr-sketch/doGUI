import { Bike, LocateFixed, MapPin, MessageCircle, Navigation, Phone } from 'lucide-react';
import {
  type DeliveryJobDto,
  formatCents,
  directionsUrl,
  SocketEvents,
  whatsappNumber,
} from '@dogui/shared';
import { useState } from 'react';
import { ErrorText, Modal } from '@/components/ui';
import { AppShell } from '@/components/AppShell';
import { useAction, useApiGet } from '@/hooks/useApi';
import { useLiveReload } from '@/hooks/useLiveReload';
import { apiFetch } from '@/lib/api';
import { ic } from '@/lib/icon';
import { type ShareState, useShareLocation } from './useShareLocation';

const LIVE = [
  SocketEvents.STORE_ORDERS_CHANGED,
  SocketEvents.WEB_ORDERS_CHANGED,
  SocketEvents.ORDER_UPDATED,
] as const;
/** Ruta de la entrega según sea de la tienda o del restaurante. */
const base = (j: DeliveryJobDto) =>
  `/delivery/${j.kind === 'TIENDA' ? 'store-orders' : 'web-orders'}/${j.id}`;
/** Hay que cobrar al entregar (y nadie lo cobró todavía). */
const mustCollect = (j: DeliveryJobDto) => j.payment === 'AL_RECIBIR' && !j.paid && !j.collected;
const hour = (iso: string) =>
  new Date(iso).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' });

/** Pantalla del repartidor: sus entregas, cómo llegar, cuánto cobrar y marcar salida y entrega. */
export function RepartoPage() {
  const list = useApiGet<DeliveryJobDto[]>('/delivery/mine');
  const action = useAction();
  const [delivering, setDelivering] = useState<DeliveryJobDto | null>(null);
  useLiveReload(LIVE, () => list.reload());

  async function depart(j: DeliveryJobDto) {
    if (await action.run(() => apiFetch(`${base(j)}/depart`, { method: 'POST' }))) {
      await list.reload();
    }
  }

  const jobs = list.data ?? [];
  const onRoad = jobs.filter((j) => j.status === 'ENVIADO');
  const sharing = useShareLocation(onRoad.length > 0);
  const waiting = jobs.filter((j) => j.status !== 'ENVIADO');

  return (
    <AppShell title="Mis entregas">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-5">
        <ErrorText>{action.error ?? list.error}</ErrorText>
        {onRoad.length > 0 && <SharingBanner state={sharing} />}
        {list.data && jobs.length === 0 && (
          <div className="flex flex-col items-center gap-3 rounded-2xl bg-slate-900 p-8 text-center">
            <Bike className="h-12 w-12 text-slate-500" aria-hidden />
            <p className="text-lg font-semibold">No tienes entregas pendientes.</p>
            <p className="text-slate-400">
              Cuando te asignen un pedido aparecerá aquí solo, sin recargar.
            </p>
          </div>
        )}
        {onRoad.length > 0 && <h2 className="text-xl font-bold">En camino ({onRoad.length})</h2>}
        {onRoad.map((j) => (
          <JobCard key={j.id} job={j} busy={action.busy} onMain={() => setDelivering(j)} />
        ))}
        {waiting.length > 0 && <h2 className="text-xl font-bold">Por salir ({waiting.length})</h2>}
        {waiting.map((j) => (
          <JobCard key={j.id} job={j} busy={action.busy} onMain={() => void depart(j)} />
        ))}
      </div>
      {delivering && (
        <DeliverModal
          job={delivering}
          onClose={() => setDelivering(null)}
          onDone={async () => {
            setDelivering(null);
            await list.reload();
          }}
        />
      )}
    </AppShell>
  );
}

function JobCard({ job: j, busy, onMain }: { job: DeliveryJobDto; busy: boolean; onMain(): void }) {
  const wa = whatsappNumber(j.phone);
  const collect = mustCollect(j);
  return (
    <article className="flex flex-col gap-3 rounded-2xl bg-slate-900 p-4 ring-1 ring-slate-800">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-2xl font-extrabold">#{j.number}</span>
        {j.zoneName && (
          <span className="rounded-full bg-slate-700 px-2.5 py-0.5 text-sm font-bold">
            {j.zoneName}
          </span>
        )}
        {j.kitchenReady === false && j.status !== 'ENVIADO' && (
          <span className="rounded-full bg-sky-700 px-2.5 py-0.5 text-sm font-bold">
            Aún en cocina
          </span>
        )}
        {j.kitchenReady && j.status !== 'ENVIADO' && (
          <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-sm font-bold">
            Listo para salir
          </span>
        )}
        <span className="ml-auto text-sm text-slate-400">
          {j.departedAt ? `Saliste ${hour(j.departedAt)}` : `Pedido ${hour(j.createdAt)}`}
        </span>
      </div>

      <div>
        <p className="text-lg font-bold">{j.customerName}</p>
        <p className="flex gap-2 text-lg">
          <MapPin className="mt-1 h-5 w-5 shrink-0 text-brand-400" aria-hidden />
          <span>{j.address}</span>
        </p>
        {j.reference && <p className="pl-7 text-slate-300">Referencia: {j.reference}</p>}
      </div>

      <div className="grid grid-cols-3 gap-2">
        <a
          href={directionsUrl(j.destination, j.address)}
          target="_blank"
          rel="noreferrer"
          className="btn-secondary flex-col gap-1 py-2 text-sm"
        >
          <Navigation className="h-5 w-5" aria-hidden /> Mapa
        </a>
        <a href={`tel:${j.phone}`} className="btn-secondary flex-col gap-1 py-2 text-sm">
          <Phone className="h-5 w-5" aria-hidden /> Llamar
        </a>
        {wa ? (
          <a
            href={`https://wa.me/${wa}?text=${encodeURIComponent(`Hola ${j.customerName}, soy el repartidor de tu pedido #${j.number}.`)}`}
            target="_blank"
            rel="noreferrer"
            className="btn-secondary flex-col gap-1 py-2 text-sm"
          >
            <MessageCircle className="h-5 w-5" aria-hidden /> WhatsApp
          </a>
        ) : (
          <span />
        )}
      </div>

      <ul className="rounded-xl bg-slate-950/60 px-3 py-2 text-slate-300">
        {j.items.map((i, k) => (
          <li key={k}>
            {i.quantity} × {i.name}
          </li>
        ))}
      </ul>
      {j.notes && (
        <p className="rounded-xl bg-amber-950/40 px-3 py-2 text-amber-200">“{j.notes}”</p>
      )}

      <p
        className={`rounded-xl px-3 py-2 text-lg font-extrabold ${collect ? 'bg-amber-500 text-slate-950' : 'bg-emerald-900/50 text-emerald-200'}`}
      >
        {collect
          ? `Cobrar ${formatCents(j.totalCents)}`
          : j.paid
            ? `Pagado · ${formatCents(j.totalCents)}`
            : j.collected
              ? `Cobrado · ${formatCents(j.totalCents)} (entrégalo en caja)`
              : `Transferencia · ${formatCents(j.totalCents)} (${j.kind === 'TIENDA' ? 'la tienda' : 'el local'} confirma el pago)`}
      </p>

      <button type="button" className="btn-primary text-lg" disabled={busy} onClick={onMain}>
        {j.status === 'ENVIADO' ? (
          'Entregado'
        ) : (
          <>
            <Bike className={ic} aria-hidden /> Salir con el pedido
          </>
        )}
      </button>
    </article>
  );
}

function DeliverModal({
  job,
  onClose,
  onDone,
}: {
  job: DeliveryJobDto;
  onClose(): void;
  onDone(): Promise<void>;
}) {
  const action = useAction();
  const collect = mustCollect(job);
  async function finish() {
    const r = await action.run(() =>
      apiFetch(`${base(job)}/deliver`, {
        method: 'POST',
        body: { collected: collect },
      }),
    );
    if (r) await onDone();
  }
  return (
    <Modal open title={`Entregar pedido #${job.number}`} onClose={onClose}>
      <div className="flex flex-col gap-4">
        {collect ? (
          <p className="text-lg">
            ¿Cobraste <strong>{formatCents(job.totalCents)}</strong> a {job.customerName}?
          </p>
        ) : (
          <p className="text-lg">¿Le entregaste el pedido a {job.customerName}?</p>
        )}
        <ErrorText>{action.error}</ErrorText>
        <button
          type="button"
          className="btn-primary text-lg"
          disabled={action.busy}
          onClick={() => void finish()}
        >
          {collect ? `Sí, cobré ${formatCents(job.totalCents)}` : 'Sí, entregado'}
        </button>
        <button type="button" className="btn-secondary" onClick={onClose}>
          Todavía no
        </button>
      </div>
    </Modal>
  );
}

/** Aviso de que el cliente ve su ubicación (solo con pedidos en camino) y si algo falla. */
function SharingBanner({ state }: { state: ShareState }) {
  if (state.kind === 'error') {
    return (
      <p role="alert" className="rounded-2xl bg-red-950/60 p-4 text-red-200 ring-1 ring-red-800">
        <strong className="block">Tu cliente no puede ver dónde vas.</strong>
        {state.message}
      </p>
    );
  }
  return (
    <p className="flex items-start gap-3 rounded-2xl bg-emerald-950/50 p-4 text-emerald-100 ring-1 ring-emerald-800">
      <LocateFixed className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <span>
        <strong className="block">
          {state.kind === 'compartiendo'
            ? 'Tu cliente ve en el mapa dónde vas'
            : 'Buscando tu ubicación…'}
        </strong>
        Solo mientras llevas pedidos en camino; se borra al entregar. Deja esta pantalla abierta (la
        app mantiene el celular encendido).
        {state.kind === 'compartiendo' && state.accuracy !== null && state.accuracy > 100 && (
          <span className="block text-amber-200">
            Señal de GPS débil (±{state.accuracy} m): sal a un lugar abierto.
          </span>
        )}
      </span>
    </p>
  );
}

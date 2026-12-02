import { plural } from '@dogui/shared';
import { ArrowLeft, Check, Hourglass } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { AppShell } from '@/components/AppShell';
import { useOnline } from '@/lib/network';
import { formatTime } from '@/lib/orderLabels';
import { discard, retry, syncNow, useOutbox } from '@/offline/outbox';
import { OUTBOX_KIND_LABELS, type OutboxEntry } from '@/offline/outboxTypes';
import { ic } from '@/lib/icon';

/** Lo guardado en este dispositivo y aún no registrado en el servidor. */
export function PendingPage() {
  const { me } = useAuth();
  const online = useOnline();
  const { entries, syncing } = useOutbox();
  const myId = me?.user.id;
  const mine = entries.filter((e) => e.userId === myId);
  const others = entries.filter((e) => e.userId !== myId);

  async function onDiscard(e: OutboxEntry) {
    const what = e.lines
      .map((l) => (l.quantity > 0 ? `${l.quantity}× ${l.name}` : l.name))
      .join(', ');
    if (
      window.confirm(
        `¿Descartar "${OUTBOX_KIND_LABELS[e.kind]}" de ${e.tableName}?\n${what}\n\nNo llegará a cocina.`,
      )
    ) {
      await discard(e.id);
    }
  }

  return (
    <AppShell title="Pendientes de enviar">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-4">
        <Link to="/mesero" className="btn-secondary self-start text-base">
          <ArrowLeft className={ic} aria-hidden /> Mesas
        </Link>

        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-slate-900 p-4">
          <p className="flex-1 text-slate-300">
            {online
              ? 'Hay conexión: lo pendiente se envía solo cada pocos segundos.'
              : 'Sin conexión: todo queda guardado en este dispositivo y se enviará al volver la conexión.'}
          </p>
          <button
            type="button"
            className="btn-primary"
            disabled={!online || syncing || mine.every((e) => e.status !== 'pendiente')}
            onClick={() => void syncNow()}
          >
            {syncing ? 'Enviando…' : 'Enviar ahora'}
          </button>
        </div>

        {mine.length === 0 && (
          <p className="rounded-2xl bg-emerald-950/50 p-6 text-center text-lg font-semibold text-emerald-300">
            <Check className={ic} aria-hidden /> Todo lo tuyo está registrado en el servidor.
          </p>
        )}

        <ul className="flex flex-col gap-3">
          {mine.map((e) => (
            <EntryCard
              key={e.id}
              entry={e}
              onRetry={() => void retry(e.id).then(() => syncNow())}
              onDiscard={() => void onDiscard(e)}
            />
          ))}
        </ul>

        {others.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="text-sm font-bold uppercase tracking-wide text-slate-400">
              De otras personas en este dispositivo
            </h2>
            <p className="text-slate-400">
              Se envían cuando esa persona vuelve a entrar con su PIN, para que el pedido quede a su
              nombre.
            </p>
            <ul className="flex flex-col gap-3">
              {others.map((e) => (
                <EntryCard key={e.id} entry={e} />
              ))}
            </ul>
          </section>
        )}
      </div>
    </AppShell>
  );
}

function EntryCard({
  entry: e,
  onRetry,
  onDiscard,
}: {
  entry: OutboxEntry;
  onRetry?: () => void;
  onDiscard?: () => void;
}) {
  const failed = e.status === 'error';
  return (
    <li
      className={`flex flex-col gap-2 rounded-2xl p-4 ${failed ? 'bg-red-950/60 ring-2 ring-red-600' : 'bg-slate-900 ring-1 ring-sky-700'}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-xl font-extrabold">
          {e.tableName} · {OUTBOX_KIND_LABELS[e.kind]}
        </p>
        <p className="text-sm text-slate-400">
          {e.userName.split(' ')[0]} · {formatTime(e.createdAt)}
          {e.attempts > 0 ? ` · ${plural(e.attempts, 'intento', 'intentos')}` : ''}
        </p>
      </div>
      <ul className="text-lg">
        {e.lines.map((l, i) => (
          <li key={i}>
            {l.quantity > 0 && <span className="font-bold">{l.quantity}× </span>}
            {l.name}
            {l.notes && <span className="text-amber-300"> “{l.notes}”</span>}
          </li>
        ))}
      </ul>
      <p className={`font-semibold ${failed ? 'text-red-300' : 'text-sky-300'}`}>
        {failed ? (
          `No se pudo registrar: ${e.error ?? 'error del servidor'}`
        ) : (
          <>
            <Hourglass className={ic} aria-hidden /> Pendiente de enviar
          </>
        )}
      </p>
      {(onRetry || onDiscard) && (
        <div className="flex flex-wrap gap-2">
          {failed && onRetry && (
            <button type="button" className="btn-secondary text-base" onClick={onRetry}>
              Reintentar
            </button>
          )}
          {onDiscard && (
            <button type="button" className="btn text-base text-red-300" onClick={onDiscard}>
              Descartar
            </button>
          )}
        </div>
      )}
    </li>
  );
}

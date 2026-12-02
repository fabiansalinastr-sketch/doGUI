import { plural } from '@dogui/shared';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { useOnline } from '@/lib/network';
import { useSocketConnected } from '@/lib/socket';
import { useOutbox } from '@/offline/outbox';

/**
 * Franja de estado de conexión, siempre visible arriba:
 *  - Sin conexión (rojo/ámbar) con cuántos envíos quedan guardados en el dispositivo.
 *  - Con conexión pero con pendientes: "Enviando…" o los que el servidor rechazó.
 */
export function ConnectionBanner() {
  const online = useOnline();
  const socket = useSocketConnected();
  const { me } = useAuth();
  const { entries, syncing } = useOutbox();

  const myId = me?.user.id;
  const mine = entries.filter((e) => e.userId === myId);
  const pending = mine.filter((e) => e.status === 'pendiente').length;
  const errors = mine.filter((e) => e.status === 'error').length;
  const others = entries.filter((e) => e.userId !== myId && e.status === 'pendiente');
  const canSeeQueue = me && ['MESERO', 'DUENO', 'SUPERVISOR'].includes(me.user.role);

  const link = canSeeQueue ? (
    <Link to="/mesero/pendientes" className="ml-2 underline underline-offset-4">
      Ver
    </Link>
  ) : null;

  if (!online) {
    return (
      <div
        role="status"
        className="sticky top-0 z-50 bg-amber-500 px-4 py-2 text-center text-base font-bold text-slate-950"
      >
        Sin conexión
        {pending > 0
          ? ` — ${plural(pending, 'envío guardado', 'envíos guardados')} en este dispositivo; se enviarán al volver la conexión.`
          : ' — puedes seguir tomando pedidos; se guardan en este dispositivo.'}
        {pending > 0 && link}
      </div>
    );
  }

  if (errors > 0) {
    return (
      <div
        role="alert"
        className="sticky top-0 z-50 bg-red-600 px-4 py-2 text-center text-base font-bold text-white"
      >
        {errors === 1
          ? '1 envío no se pudo registrar. Revísalo.'
          : `${errors} envíos no se pudieron registrar. Revísalos.`}
        {link}
      </div>
    );
  }

  if (pending > 0) {
    return (
      <div
        role="status"
        className="sticky top-0 z-50 bg-sky-600 px-4 py-2 text-center text-base font-bold text-white"
      >
        {syncing
          ? `Enviando ${plural(pending, 'pendiente', 'pendientes')}…`
          : `${plural(pending, 'envío pendiente', 'envíos pendientes')} de sincronizar.`}
        {link}
      </div>
    );
  }

  if (me && !socket) {
    return (
      <div
        role="status"
        className="sticky top-0 z-50 bg-slate-700 px-4 py-1 text-center text-sm font-semibold text-slate-100"
      >
        Reconectando el tiempo real…
      </div>
    );
  }

  if (others.length > 0 && canSeeQueue) {
    const names = [...new Set(others.map((e) => e.userName.split(' ')[0]))].join(', ');
    return (
      <div
        role="status"
        className="sticky top-0 z-50 bg-slate-700 px-4 py-2 text-center text-sm font-semibold text-slate-100"
      >
        Hay {plural(others.length, 'envío', 'envíos')} de {names} sin enviar: se enviarán cuando
        vuelva a entrar con su PIN.
        {link}
      </div>
    );
  }
  return null;
}

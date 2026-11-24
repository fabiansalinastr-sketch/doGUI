import { Clock } from 'lucide-react';
import { type OnlineStatus } from '@dogui/shared';

/** Aviso al cliente cuando el local no recibe pedidos ahora (fuera de horario o en pausa). */
export function ClosedNotice({
  status,
  tone = 'claro',
}: {
  status: OnlineStatus;
  tone?: 'claro' | 'carta';
}) {
  if (status.open) return null;
  const title =
    status.reason === 'PAUSA'
      ? 'Por ahora no estamos recibiendo pedidos'
      : 'Estamos fuera del horario de pedidos';
  return (
    <div
      role="status"
      className={`flex items-start gap-3 rounded-2xl p-4 ${tone === 'claro' ? 'bg-amber-50 text-amber-950 ring-1 ring-amber-200' : 'bg-amber-400/15 ring-1 ring-inset ring-amber-400/30'}`}
    >
      <Clock className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <span>
        <strong className="block">{title}</strong>
        {status.opensAt
          ? `Vuelve a recibir pedidos ${status.opensAt}. Puedes ver todo mientras tanto.`
          : 'Puedes ver todo mientras tanto; vuelve en un rato.'}
      </span>
    </div>
  );
}

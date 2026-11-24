import { Pause, Play } from 'lucide-react';
import { type OnlinePauseDto, PAUSE_OPTIONS } from '@dogui/shared';
import { useState } from 'react';
import { ErrorText } from '@/components/ui';
import { useAction } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';
import { ic } from '@/lib/icon';

/**
 * «Pausar pedidos» para el personal: cuando el local está lleno o falta un repartidor, deja de
 * recibir pedidos online por un rato (el cliente ve el aviso) y se reanuda con un toque.
 */
export function OnlinePauseControl({
  pause,
  onChanged,
}: {
  pause: OnlinePauseDto;
  onChanged(): void;
}) {
  const action = useAction();
  const [choosing, setChoosing] = useState(false);

  async function send(path: string, body?: object) {
    if (await action.run(() => apiFetch(path, { method: 'POST', body }))) {
      setChoosing(false);
      onChanged();
    }
  }

  const paused = pause.reason === 'PAUSA';
  return (
    <section
      className={`flex flex-col gap-3 rounded-2xl p-4 ring-1 ${paused ? 'bg-amber-950/50 ring-amber-700' : pause.open ? 'bg-slate-900 ring-slate-800' : 'bg-slate-900 ring-slate-700'}`}
    >
      <div className="flex flex-wrap items-center gap-3">
        <span
          className={`h-3 w-3 shrink-0 rounded-full ${pause.open ? 'bg-emerald-400' : paused ? 'bg-amber-400' : 'bg-slate-500'}`}
          aria-hidden
        />
        <p className="mr-auto font-semibold">
          {pause.open
            ? 'Recibiendo pedidos online'
            : paused
              ? `En pausa${pause.opensAt ? ` hasta ${pause.opensAt.replace(/^hoy a las /, 'las ')}` : ' hasta que la reanudes'}`
              : `Fuera de horario${pause.opensAt ? ` · abre ${pause.opensAt}` : ''}`}
        </p>
        {paused ? (
          <button
            type="button"
            className="btn-primary text-base"
            disabled={action.busy}
            onClick={() => void send('/store-online/resume')}
          >
            <Play className={ic} aria-hidden /> Reanudar
          </button>
        ) : (
          pause.open && (
            <button
              type="button"
              className="btn-secondary text-base"
              onClick={() => setChoosing((c) => !c)}
              aria-expanded={choosing}
            >
              <Pause className={ic} aria-hidden /> Pausar pedidos
            </button>
          )
        )}
      </div>
      {choosing && !paused && (
        <div className="flex flex-wrap gap-2">
          {PAUSE_OPTIONS.map((o) => (
            <button
              key={o.label}
              type="button"
              className="btn-secondary text-base"
              disabled={action.busy}
              onClick={() => void send('/store-online/pause', { minutes: o.minutes })}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}
      <ErrorText>{action.error}</ErrorText>
    </section>
  );
}

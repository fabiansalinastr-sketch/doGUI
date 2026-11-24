import { DAY_NAMES, DAY_ORDER, type DayHours, type WeekHours } from '@dogui/shared';
import { Toggle } from '@/components/ui';

const DEFAULT: DayHours = { open: '11:00', close: '22:00' };
const input =
  'h-11 rounded-xl bg-slate-950 px-3 text-base ring-1 ring-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500';

/**
 * Horario de los pedidos online: «a cualquier hora» o día por día. Si un día cierra después de
 * medianoche (ej. 18:00 a 02:00), se escribe tal cual.
 */
export function HoursEditor({
  value,
  onChange,
}: {
  value: WeekHours | null;
  onChange(v: WeekHours | null): void;
}) {
  const always = value === null;
  const set = (day: number, h: DayHours | null) => {
    const next = [...(value ?? Array.from({ length: 7 }, () => null))];
    next[day] = h;
    onChange(next);
  };
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 font-semibold">Horario de pedidos online</legend>
      <Toggle
        checked={!always}
        onChange={(v) => onChange(v ? Array.from({ length: 7 }, () => ({ ...DEFAULT })) : null)}
        label="Usar horario"
        onLabel="Solo en el horario"
        offLabel="A cualquier hora"
      />
      {always ? (
        <p className="text-sm text-slate-400">
          Se reciben pedidos a toda hora. Usa «Pausar pedidos» cuando no puedas atender.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {DAY_ORDER.map((d) => {
            const h = value![d] ?? null;
            return (
              <li key={d} className="flex flex-wrap items-center gap-2">
                <span className="w-24 font-semibold capitalize">{DAY_NAMES[d]}</span>
                <Toggle
                  checked={!!h}
                  onChange={(v) => set(d, v ? { ...DEFAULT } : null)}
                  label={`Atender el ${DAY_NAMES[d]}`}
                  onLabel="Abierto"
                  offLabel="Cerrado"
                />
                {h && (
                  <>
                    <input
                      type="time"
                      className={input}
                      aria-label={`${DAY_NAMES[d]}: abre`}
                      value={h.open}
                      onChange={(e) => e.target.value && set(d, { ...h, open: e.target.value })}
                    />
                    <span className="text-slate-400">a</span>
                    <input
                      type="time"
                      className={input}
                      aria-label={`${DAY_NAMES[d]}: cierra`}
                      value={h.close}
                      onChange={(e) => e.target.value && set(d, { ...h, close: e.target.value })}
                    />
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </fieldset>
  );
}

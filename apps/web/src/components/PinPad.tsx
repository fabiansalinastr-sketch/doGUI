import { Delete } from 'lucide-react';
import { PIN_LENGTH } from '@dogui/shared';
import { useCallback, useEffect, useState } from 'react';

interface Props {
  disabled?: boolean;
  /** Se llama al completar los 4 dígitos. Si devuelve false, el teclado se limpia y vibra. */
  onComplete(pin: string): Promise<boolean>;
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'] as const;

/** Teclado numérico grande para PIN; también acepta el teclado físico. */
export function PinPad({ disabled, onComplete }: Props) {
  const [pin, setPin] = useState('');
  const [shake, setShake] = useState(false);

  const press = useCallback(
    (key: string) => {
      if (disabled) return;
      if (key === '⌫') {
        setPin((p) => p.slice(0, -1));
        return;
      }
      if (!/^\d$/.test(key)) return;
      setPin((p) => (p.length < PIN_LENGTH ? p + key : p));
    },
    [disabled],
  );

  useEffect(() => {
    if (pin.length !== PIN_LENGTH) return;
    let alive = true;
    void onComplete(pin).then((ok) => {
      if (!alive || ok) return;
      setShake(true);
      if ('vibrate' in navigator) navigator.vibrate?.(150);
      window.setTimeout(() => {
        setShake(false);
        setPin('');
      }, 400);
    });
    return () => {
      alive = false;
    };
  }, [pin, onComplete]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Backspace') press('⌫');
      else press(e.key);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [press]);

  return (
    <div className="flex flex-col items-center gap-8">
      <div
        className={`flex gap-4 ${shake ? 'animate-[shake_0.4s]' : ''}`}
        aria-label={`${pin.length} de ${PIN_LENGTH} dígitos`}
        role="status"
      >
        {Array.from({ length: PIN_LENGTH }, (_, i) => (
          <span
            key={i}
            className={`h-5 w-5 rounded-full border-2 transition-colors ${
              i < pin.length ? 'border-brand-500 bg-brand-500' : 'border-slate-500'
            }`}
          />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-3">
        {KEYS.map((k, i) =>
          k === '' ? (
            <span key={i} />
          ) : (
            <button
              key={i}
              type="button"
              disabled={disabled}
              onClick={() => press(k)}
              aria-label={k === '⌫' ? 'Borrar' : k}
              className="inline-flex h-20 w-20 items-center justify-center rounded-2xl bg-slate-800 text-3xl font-semibold text-slate-100 transition active:scale-95 active:bg-slate-700 disabled:opacity-50 sm:h-24 sm:w-24"
            >
              {k === '⌫' ? <Delete className="h-8 w-8" aria-hidden /> : k}
            </button>
          ),
        )}
      </div>
    </div>
  );
}

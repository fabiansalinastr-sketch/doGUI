import { useEffect, useRef } from 'react';

/** Cada cuánto se repite el aviso mientras haya pedidos sin aceptar. */
const REPEAT_MS = 30_000;

let ctx: AudioContext | null = null;
/** Los navegadores solo permiten sonido después de un toque: se prepara con el primero. */
function unlockAudio() {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    /* sin audio: queda la vibración y el título */
  }
}
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', unlockAudio, { passive: true });
  window.addEventListener('keydown', unlockAudio);
}

/** Tres tonos cortos y claros, distintos a cualquier sonido del celular. */
function ding() {
  if (!ctx || ctx.state !== 'running') return;
  const t0 = ctx.currentTime;
  [880, 1175, 1568].forEach((freq, i) => {
    const osc = ctx!.createOscillator();
    const gain = ctx!.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const t = t0 + i * 0.18;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    osc.connect(gain).connect(ctx!.destination);
    osc.start(t);
    osc.stop(t + 0.18);
  });
}

/**
 * Aviso de pedidos online nuevos: suena y vibra al llegar uno y se repite cada 30 s mientras
 * haya pedidos sin aceptar; el título de la pestaña muestra cuántos esperan.
 */
export function useNewOrderAlert(nuevos: number) {
  const prev = useRef<number | null>(null);
  const baseTitle = useRef(document.title);

  useEffect(() => {
    const alert = () => {
      ding();
      try {
        navigator.vibrate?.([200, 100, 200]);
      } catch {
        /* sin vibración */
      }
    };
    // Al abrir la pantalla no suena por los que ya había; sí por cada pedido que llegue.
    if (prev.current !== null && nuevos > prev.current) alert();
    prev.current = nuevos;

    if (nuevos === 0) {
      document.title = baseTitle.current;
      return;
    }
    document.title = `(${nuevos}) Pedido${nuevos > 1 ? 's' : ''} nuevo${nuevos > 1 ? 's' : ''} · doGui`;
    const t = window.setInterval(alert, REPEAT_MS);
    return () => window.clearInterval(t);
  }, [nuevos]);

  useEffect(
    () => () => {
      document.title = baseTitle.current;
    },
    [],
  );
}

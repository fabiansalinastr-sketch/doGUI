/**
 * Avisos sonoros generados con Web Audio (sin archivos de audio). Los navegadores bloquean el
 * sonido hasta que la persona toca la pantalla una vez: `unlockAudio()` se llama en ese toque.
 */
type Kind = 'nuevo' | 'cancelado' | 'listo';

let ctx: AudioContext | null = null;
const listeners = new Set<() => void>();

function getCtx(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx = new Ctor();
  ctx.onstatechange = () => listeners.forEach((l) => l());
  return ctx;
}

export function isAudioUnlocked(): boolean {
  return getCtx()?.state === 'running';
}

export async function unlockAudio(): Promise<boolean> {
  const c = getCtx();
  if (!c) return false;
  if (c.state !== 'running') await c.resume().catch(() => undefined);
  listeners.forEach((l) => l());
  return c.state === 'running';
}

export function onAudioStateChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Secuencias de tonos (frecuencia Hz, duración s), distintas para cada aviso. */
const PATTERNS: Record<Kind, [number, number][]> = {
  nuevo: [
    [880, 0.15],
    [1175, 0.25],
  ],
  listo: [
    [660, 0.12],
    [880, 0.12],
    [1320, 0.3],
  ],
  cancelado: [
    [440, 0.2],
    [330, 0.35],
  ],
};

export function playSound(kind: Kind): void {
  const c = getCtx();
  if (!c || c.state !== 'running') return;
  let t = c.currentTime;
  for (const [freq, dur] of PATTERNS[kind]) {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.5, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(c.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
    t += dur + 0.05;
  }
}

export function vibrate(pattern: number[]): void {
  // El navegador solo permite vibrar después de que la persona tocó la pantalla.
  const activation = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } })
    .userActivation;
  if (activation && !activation.hasBeenActive) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // no soportado
  }
}

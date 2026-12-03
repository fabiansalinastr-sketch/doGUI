import { RotateCcw, Sparkles, Trophy, X } from 'lucide-react';
import { type CartaGameDto } from '@dogui/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Shell } from './CartaPage';

/** Parejas por partida: 12 cartas en 3 × 4, entra en cualquier celular sin desplazar. */
const PAIRS = 6;
/** Si faltan fotos de platos, el juego se completa con dibujos de comida. */
const DRAWINGS = ['🍕', '🍔', '🌮', '🍟', '🥗', '🍰', '🍹', '🍦', '🥟', '🍗', '🍩', '🥤'];
const BEST_KEY = 'dogui.memoria.mejor';

type Face = { key: string; photo?: string; drawing?: string };
type Card = { id: number; face: Face; matched: boolean };
type Best = { moves: number; seconds: number };

function shuffle<T>(list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

function newDeck(photos: string[]): Card[] {
  const unique = shuffle([...new Set(photos)]).slice(0, PAIRS);
  const faces: Face[] = unique.map((p) => ({ key: p, photo: p }));
  for (const d of shuffle(DRAWINGS)) {
    if (faces.length >= PAIRS) break;
    faces.push({ key: d, drawing: d });
  }
  return shuffle([...faces, ...faces]).map((face, id) => ({ id, face, matched: false }));
}

function loadBest(key: string): Best | null {
  try {
    const all = JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}') as Record<string, Best>;
    return all[key] ?? null;
  } catch {
    return null;
  }
}

function saveBest(key: string, best: Best) {
  try {
    const all = JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}') as Record<string, Best>;
    localStorage.setItem(BEST_KEY, JSON.stringify({ ...all, [key]: best }));
  } catch {
    // Sin almacenamiento (modo privado): el récord dura solo esta partida.
  }
}

const isBetter = (a: Best, b: Best | null) =>
  !b || a.moves < b.moves || (a.moves === b.moves && a.seconds < b.seconds);

/**
 * «Juega mientras esperas»: memoria con las fotos de los platos del negocio, pintada con el
 * estilo de su carta. Todo pasa en el celular (no envía nada); el récord queda en el equipo.
 */
export function MemoryGame({
  game,
  businessName,
  onClose,
}: {
  game: CartaGameDto;
  businessName: string;
  onClose(): void;
}) {
  const [cards, setCards] = useState(() => newDeck(game.photos));
  const [open, setOpen] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [result, setResult] = useState<{ score: Best; record: boolean } | null>(null);
  const [best, setBest] = useState(() => loadBest(businessName));
  const lock = useRef(false);
  const closeBtn = useRef<HTMLButtonElement>(null);

  // Pantalla completa: la carta de atrás no se desplaza y Escape cierra.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  // Las fotos se bajan al abrir el juego, así no aparecen en blanco al voltear.
  useEffect(() => {
    for (const c of cards) if (c.face.photo) new Image().src = c.face.photo;
  }, [cards]);

  useEffect(() => {
    if (startedAt === null || result) return;
    const id = window.setInterval(
      () => setSeconds(Math.floor((Date.now() - startedAt) / 1000)),
      500,
    );
    return () => window.clearInterval(id);
  }, [startedAt, result]);

  const restart = useCallback(() => {
    setCards(newDeck(game.photos));
    setOpen([]);
    setMoves(0);
    setStartedAt(null);
    setSeconds(0);
    setResult(null);
    lock.current = false;
  }, [game.photos]);

  function flip(index: number) {
    const card = cards[index]!;
    if (lock.current || card.matched || open.includes(index)) return;
    if (startedAt === null) setStartedAt(Date.now());
    if (open.length === 0) {
      setOpen([index]);
      return;
    }
    const first = open[0]!;
    const pair = [first, index];
    const total = moves + 1;
    setOpen(pair);
    setMoves(total);
    lock.current = true;
    const match = cards[first]!.face.key === card.face.key;
    window.setTimeout(
      () => {
        lock.current = false;
        setOpen([]);
        if (!match) return;
        const next = cards.map((c, i) => (pair.includes(i) ? { ...c, matched: true } : c));
        setCards(next);
        if (next.every((c) => c.matched)) {
          const score = {
            moves: total,
            seconds: Math.max(1, Math.round((Date.now() - (startedAt ?? Date.now())) / 1000)),
          };
          const record = isBetter(score, best);
          if (record) {
            saveBest(businessName, score);
            setBest(score);
          }
          setResult({ score, record });
        }
      },
      match ? 350 : 850,
    );
  }

  const found = useMemo(() => cards.filter((c) => c.matched).length / 2, [cards]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Juego de memoria"
      className="fixed inset-0 z-50"
    >
      <Shell carta={game}>
        <div className="mx-auto flex min-h-[100dvh] max-w-md flex-col px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-[max(1.25rem,env(safe-area-inset-top))]">
          <header className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-bold uppercase tracking-[0.14em] text-carta-accent-text">
                Juega mientras esperas
              </p>
              <h2 className="carta-heading text-2xl font-extrabold leading-tight">
                Encuentra las parejas
              </h2>
            </div>
            <button
              ref={closeBtn}
              type="button"
              onClick={onClose}
              aria-label="Cerrar el juego"
              className="carta-pill flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-carta-line/[0.06] ring-1 ring-inset ring-carta-line/10 active:scale-[0.97]"
            >
              <X className="h-5 w-5" aria-hidden />
            </button>
          </header>

          <div
            className="mt-4 flex items-center justify-between text-sm font-bold text-carta-muted"
            aria-live="polite"
          >
            <span>
              Parejas{' '}
              <span className="text-carta-text tabular-nums">
                {found}/{PAIRS}
              </span>
            </span>
            <span>
              Movimientos <span className="text-carta-text tabular-nums">{moves}</span>
            </span>
            <span>
              Tiempo <span className="text-carta-text tabular-nums">{seconds} s</span>
            </span>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2.5">
            {cards.map((c, i) => {
              const shown = c.matched || open.includes(i);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => flip(i)}
                  disabled={c.matched}
                  aria-label={
                    c.matched
                      ? `Carta ${i + 1}, pareja encontrada`
                      : shown
                        ? `Carta ${i + 1}, descubierta`
                        : `Carta ${i + 1}`
                  }
                  data-open={shown}
                  data-matched={c.matched}
                  className="memo-card aspect-[3/4] w-full rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-carta-accent"
                >
                  <span className="memo-inner">
                    <span className="memo-face memo-back flex items-center justify-center rounded-2xl bg-carta-accent ring-1 ring-inset ring-black/10">
                      {game.logoUrl ? (
                        <img
                          src={game.logoUrl}
                          alt=""
                          className="h-1/3 w-1/3 rounded-xl object-cover opacity-90 ring-2 ring-white/40"
                          referrerPolicy="no-referrer"
                          draggable={false}
                        />
                      ) : (
                        <Sparkles className="h-8 w-8 text-carta-on-accent opacity-80" aria-hidden />
                      )}
                    </span>
                    <span className="memo-face memo-front flex items-center justify-center overflow-hidden rounded-2xl bg-carta-card ring-1 ring-inset ring-carta-line/10">
                      {c.face.photo ? (
                        <img
                          src={c.face.photo}
                          alt=""
                          className="h-full w-full object-cover"
                          referrerPolicy="no-referrer"
                          draggable={false}
                        />
                      ) : (
                        <span className="text-5xl" aria-hidden>
                          {c.face.drawing}
                        </span>
                      )}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          <p className="mt-4 text-center text-sm text-carta-faint">
            {best
              ? `Tu récord: ${best.moves} movimientos · ${best.seconds} s`
              : 'Voltea dos cartas por turno. ¿Cuántos movimientos te toma?'}
          </p>
        </div>

        {result && (
          <div className="fixed inset-0 z-10 flex items-end justify-center bg-black/50 p-4 sm:items-center">
            <div
              role="alertdialog"
              aria-label="Ganaste"
              className="memo-win w-full max-w-sm rounded-3xl bg-carta-card p-6 text-center shadow-2xl ring-1 ring-inset ring-carta-line/10"
            >
              <Trophy className="mx-auto h-12 w-12 text-carta-accent-text" aria-hidden />
              <p className="carta-heading mt-3 text-2xl font-extrabold">¡Lo lograste!</p>
              <p className="mt-1 text-carta-muted">
                {result.score.moves} movimientos en {result.score.seconds} segundos.
              </p>
              {result.record && (
                <p className="mt-2 font-extrabold text-carta-accent-text">¡Nuevo récord!</p>
              )}
              <p className="mt-3 text-sm text-carta-faint">
                Gracias por esperar en {businessName}.
              </p>
              <div className="mt-5 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={restart}
                  className="carta-cta flex h-14 items-center justify-center gap-2 rounded-2xl bg-carta-accent text-lg font-extrabold text-carta-on-accent active:scale-[0.97]"
                >
                  <RotateCcw className="h-5 w-5" aria-hidden /> Jugar otra vez
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex h-12 items-center justify-center rounded-2xl bg-carta-line/[0.06] font-bold ring-1 ring-inset ring-carta-line/10 active:scale-[0.97]"
                >
                  Volver
                </button>
              </div>
            </div>
          </div>
        )}
      </Shell>
    </div>
  );
}

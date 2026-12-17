import { Check, CameraOff, TriangleAlert, X } from 'lucide-react';
import { type BarcodeFormat } from 'barcode-detector/ponyfill';
import { useEffect, useRef, useState } from 'react';

/** Lector de códigos del navegador (Chrome en Android). No está en los tipos de TypeScript. */
interface DetectedBarcode {
  rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedBarcode[]>;
}
interface BarcodeDetectorCtor {
  new (opts?: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats(): Promise<string[]>;
}

/** Formatos de las etiquetas de doGui (EAN-13 o Code 128) y de las que traen las prendas. */
const WANTED: BarcodeFormat[] = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
  'qr_code',
];

function nativeDetector(): BarcodeDetectorCtor | null {
  const c = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  return c ?? null;
}

/**
 * El lector del navegador si lo trae (Chrome en Android); si no (iPhone, computadores), el de la
 * librería ZXing. Su motor (WebAssembly) se descarga de doGui solo al abrir la cámara.
 */
async function makeDetector(): Promise<BarcodeDetectorLike> {
  const Native = nativeDetector();
  if (Native) {
    const supported = await Native.getSupportedFormats().catch(() => [] as string[]);
    const formats = WANTED.filter((f) => supported.includes(f));
    if (formats.length > 0) return new Native({ formats });
  }
  const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
    import('barcode-detector/ponyfill'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ]);
  prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) =>
        path.endsWith('.wasm') ? wasmUrl : prefix + path,
    },
  });
  return new BarcodeDetector({ formats: WANTED });
}

/** Resultado de un código leído en modo continuo: se muestra sobre la cámara. */
export interface ScanResult {
  ok: boolean;
  text: string;
}

/** El mismo código no se vuelve a leer antes de esto (para no sumar la prenda dos veces). */
const SAME_CODE_MS = 1500;
/** Pausa tras cada lectura, para que dé tiempo de apartar la prenda. */
const AFTER_READ_MS = 700;

let audio: AudioContext | null = null;
/** Pitido corto: agudo si se agregó, grave si no. */
function beep(ok: boolean): void {
  try {
    audio ??= new AudioContext();
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.frequency.value = ok ? 1320 : 330;
    gain.gain.setValueAtTime(0.15, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.15);
    osc.connect(gain).connect(audio.destination);
    osc.start();
    osc.stop(audio.currentTime + 0.16);
  } catch {
    /* sin sonido: queda la vibración y el mensaje */
  }
}

/**
 * Escanear con la cámara del celular: abre la cámara trasera, busca un código de barras en la
 * imagen y lo entrega (como si lo hubiera escrito un lector USB). Normalmente se cierra al
 * leerlo; en modo continuo (`continuous`) sigue abierta y cada código se agrega con un pitido,
 * hasta tocar «Listo».
 */
export function CameraScanner({
  onCode,
  onClose,
  continuous = false,
}: {
  onCode(code: string): ScanResult | void;
  onClose(): void;
  continuous?: boolean;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [last, setLast] = useState<(ScanResult & { at: number }) | null>(null);
  const [added, setAdded] = useState(0);
  // Siempre la versión más reciente, sin reiniciar la cámara cuando cambian.
  const done = useRef(onCode);
  done.current = onCode;

  useEffect(() => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setProblem(
        'Este navegador no deja usar la cámara. Actualízalo, usa un lector de códigos USB o Bluetooth, o escribe el código.',
      );
      return;
    }
    let stream: MediaStream | null = null;
    let timer = 0;
    let stopped = false;
    let lastCode = '';
    let lastAt = 0;

    void (async () => {
      try {
        // Cámara y lector a la vez: el lector de la librería tarda un poco en descargarse.
        const detecting = makeDetector().catch(() => {
          throw new Error('formats');
        });
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
          audio: false,
        });
        if (stopped || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const detector = await detecting;
        if (stopped) return;
        setReady(true);
        const tick = async () => {
          if (stopped || !video.current) return;
          try {
            const [hit] = await detector.detect(video.current);
            const code = hit?.rawValue.trim();
            const now = Date.now();
            if (code && !(code === lastCode && now - lastAt < SAME_CODE_MS)) {
              navigator.vibrate?.(80);
              if (!continuous) {
                stopped = true;
                done.current(code);
                return;
              }
              lastCode = code;
              lastAt = now;
              const res = done.current(code) ?? { ok: true, text: code };
              beep(res.ok);
              setLast({ ...res, at: now });
              if (res.ok) setAdded((n) => n + 1);
              timer = window.setTimeout(() => void tick(), AFTER_READ_MS);
              return;
            }
            // El código sigue a la vista: se cuenta desde la última vez que se vio.
            if (code && code === lastCode) lastAt = now;
          } catch {
            // Un cuadro que no se pudo leer: se intenta con el siguiente.
          }
          timer = window.setTimeout(() => void tick(), 120);
        };
        void tick();
      } catch (e) {
        const name = (e as { name?: string }).name;
        setProblem(
          name === 'NotAllowedError' || name === 'SecurityError'
            ? 'No hay permiso para usar la cámara. Tócalo en el candado junto a la dirección (arriba) → Permisos → Cámara → Permitir, y vuelve a intentar.'
            : name === 'NotFoundError' || name === 'OverconstrainedError'
              ? 'No encontramos una cámara en este equipo.'
              : (e as Error).message === 'formats'
                ? 'No se pudo cargar el lector de códigos. Revisa tu conexión y vuelve a intentar.'
                : 'No se pudo abrir la cámara. Ciérrala en otras apps y vuelve a intentar.',
        );
      }
    })();

    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
    // Se decide al abrir: cambiarlo con la cámara abierta no la reinicia.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Escanear con la cámara"
      className="fixed inset-0 z-50 flex flex-col bg-black text-white"
    >
      <div className="flex items-center justify-between gap-3 px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))]">
        <p className="text-lg font-bold">
          {continuous ? 'Escanea las prendas una por una' : 'Apunta al código de barras'}
        </p>
        {continuous ? (
          <button type="button" onClick={onClose} className="btn-primary shrink-0 px-5">
            <Check className="h-5 w-5" aria-hidden />
            Listo{added > 0 ? ` (${added})` : ''}
          </button>
        ) : (
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar la cámara"
            className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10"
          >
            <X className="h-6 w-6" aria-hidden />
          </button>
        )}
      </div>

      <div className="relative flex-1 overflow-hidden">
        <video
          ref={video}
          muted
          playsInline
          className="absolute inset-0 h-full w-full object-cover"
        />
        {ready && !problem && (
          // Guía: el código va dentro del recuadro.
          <div
            aria-hidden
            className="pointer-events-none absolute left-1/2 top-1/2 h-36 w-[80%] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl shadow-[0_0_0_9999px_rgba(0,0,0,0.45)] ring-4 ring-brand-500"
          />
        )}
        {problem && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-8 text-center">
            <CameraOff className="h-12 w-12 text-slate-400" aria-hidden />
            <p role="alert" className="max-w-sm text-lg font-semibold">
              {problem}
            </p>
            <button type="button" onClick={onClose} className="btn-secondary">
              Volver
            </button>
          </div>
        )}
        {!ready && !problem && (
          <p className="absolute inset-0 flex items-center justify-center text-slate-300">
            Abriendo la cámara…
          </p>
        )}
      </div>

      {continuous && last && (
        <p
          key={last.at}
          role="status"
          className={`mx-4 mt-3 flex items-center gap-2 rounded-xl px-4 py-3 text-lg font-semibold ${
            last.ok ? 'bg-green-600/25 text-green-100' : 'bg-red-600/25 text-red-100'
          }`}
        >
          {last.ok ? (
            <Check className="h-5 w-5 shrink-0" aria-hidden />
          ) : (
            <TriangleAlert className="h-5 w-5 shrink-0" aria-hidden />
          )}
          {last.text}
        </p>
      )}
      <p className="px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 text-center text-sm text-slate-300">
        {continuous
          ? 'Cada prenda se agrega con un pitido. Para sumar otra igual, aparta el celular y vuelve a apuntar.'
          : 'Se agrega solo al leerlo. Si no lo lee, acerca o aleja un poco el celular.'}
      </p>
    </div>
  );
}

import { CameraOff, X } from 'lucide-react';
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

/**
 * Escanear con la cámara del celular: abre la cámara trasera, busca un código de barras en la
 * imagen y lo entrega (como si lo hubiera escrito un lector USB). Se cierra solo al leerlo.
 */
export function CameraScanner({
  onCode,
  onClose,
}: {
  onCode(code: string): void;
  onClose(): void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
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
            if (code) {
              navigator.vibrate?.(80);
              stopped = true;
              done.current(code);
              return;
            }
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
        <p className="text-lg font-bold">Apunta al código de barras</p>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar la cámara"
          className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10"
        >
          <X className="h-6 w-6" aria-hidden />
        </button>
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

      <p className="px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 text-center text-sm text-slate-300">
        Se agrega solo al leerlo. Si no lo lee, acerca o aleja un poco el celular.
      </p>
    </div>
  );
}

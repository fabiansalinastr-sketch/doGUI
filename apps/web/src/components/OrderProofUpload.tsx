import { Camera, CheckCircle2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { errorMessage } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';
import { prepareProofPhoto } from '@/lib/photo';

/**
 * El cliente adjunta la foto del comprobante de su transferencia desde el seguimiento del pedido
 * (sin cuenta: basta el enlace privado). Se achica en el celular y se guarda privada: solo el
 * negocio la ve. Puede cambiarla mientras el pedido siga abierto.
 */
export function OrderProofUpload<T>({
  path,
  proofAt,
  onDone,
  tone,
}: {
  /** Ruta de la API para subirla (…/pedido/:token/comprobante). */
  path: string;
  proofAt: string | null;
  onDone(order: T): void;
  tone: 'carta' | 'claro';
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const blob = await prepareProofPhoto(file);
      const form = new FormData();
      form.append('foto', blob, 'comprobante.jpg');
      onDone(
        await apiFetch<T>(path, { method: 'POST', auth: false, body: form, timeoutMs: 30_000 }),
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  const carta = tone === 'carta';
  const sent = proofAt
    ? new Date(proofAt).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' })
    : null;

  return (
    <div className="flex flex-col gap-2">
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => void pick(e.target.files?.[0])}
      />
      {sent && (
        <p
          className={`flex items-center gap-2 font-bold ${carta ? 'text-emerald-500' : 'text-emerald-700'}`}
        >
          <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden />
          Comprobante enviado a las {sent}. Lo revisan y confirman tu pedido.
        </p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        className={
          sent
            ? `flex h-12 items-center justify-center gap-2 rounded-2xl font-bold disabled:opacity-60 ${
                carta
                  ? 'bg-carta-line/[0.06] ring-1 ring-inset ring-carta-line/10'
                  : 'bg-white ring-1 ring-black/10'
              }`
            : `flex h-14 items-center justify-center gap-2 rounded-2xl text-lg font-extrabold disabled:opacity-60 ${
                carta ? 'carta-cta bg-carta-accent text-carta-on-accent' : 'bg-[#ef6210] text-white'
              }`
        }
      >
        <Camera className="h-5 w-5" aria-hidden />
        {busy ? 'Subiendo…' : sent ? 'Cambiar la foto' : 'Adjuntar foto del comprobante'}
      </button>
      {error && (
        <p role="alert" className={`font-semibold ${carta ? 'text-red-400' : 'text-red-700'}`}>
          {error}
        </p>
      )}
    </div>
  );
}

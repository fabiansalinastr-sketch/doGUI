import { Camera, RefreshCw, X } from 'lucide-react';
import { type MediaUploadResponse } from '@dogui/shared';
import { useEffect, useRef, useState } from 'react';
import { getAccessToken } from '@/auth/session';
import { apiFetch } from '@/lib/api';
import { prepareProofPhoto } from '@/lib/photo';

/**
 * Foto del comprobante de una transferencia: abre la cámara del celular (o elige una imagen en
 * la computadora), la achica y la sube como foto privada. Devuelve el id para el pago.
 */
export function ProofPhotoButton({
  value,
  onChange,
}: {
  value: string | null;
  onChange(id: string | null): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Libera la vista previa local al cambiarla o al cerrar.
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const blob = await prepareProofPhoto(file);
      const form = new FormData();
      form.append('foto', blob, 'comprobante.jpg');
      const r = await apiFetch<MediaUploadResponse>('/media/comprobantes', {
        method: 'POST',
        body: form,
        timeoutMs: 30_000,
      });
      setPreview(URL.createObjectURL(blob));
      onChange(r.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo subir la foto.');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => void pick(e.target.files?.[0])}
      />
      {value && preview ? (
        <div className="flex items-center gap-3">
          <img
            src={preview}
            alt="Foto del comprobante"
            className="h-20 w-16 rounded-lg object-cover ring-1 ring-slate-600"
          />
          <button
            type="button"
            className="btn-secondary text-base"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            <RefreshCw className="h-5 w-5" aria-hidden /> Otra foto
          </button>
          <button
            type="button"
            className="btn-secondary px-3 text-red-300"
            aria-label="Quitar la foto"
            onClick={() => {
              setPreview(null);
              onChange(null);
            }}
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="btn-secondary self-start text-base"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          <Camera className="h-5 w-5" aria-hidden />
          {busy ? 'Subiendo…' : 'Foto del comprobante'}
        </button>
      )}
      {error && <p className="text-sm font-semibold text-red-300">{error}</p>}
    </div>
  );
}

/** Abre la foto privada del comprobante (se pide con la sesión de caja o del dueño). */
export function ProofPhotoLink({
  id,
  label = 'Ver foto del comprobante',
  className = 'ml-2 font-semibold text-sky-700 underline',
}: {
  id: string;
  label?: string;
  className?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);

  async function open() {
    setError(null);
    try {
      const token = await getAccessToken();
      const res = await fetch(`/api/media/comprobantes/${id}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error();
      setUrl(URL.createObjectURL(await res.blob()));
    } catch {
      setError('No se pudo abrir la foto.');
    }
  }

  return (
    <span className="no-print">
      <button type="button" className={className} onClick={open}>
        {label}
      </button>
      {error && <span className="ml-2 text-red-600">{error}</span>}
      {url && (
        <span
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-label="Foto del comprobante"
          onClick={() => setUrl(null)}
        >
          <img
            src={url}
            alt="Comprobante de transferencia"
            className="max-h-full max-w-full rounded-lg"
          />
        </span>
      )}
    </span>
  );
}

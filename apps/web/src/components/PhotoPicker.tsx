import { type MediaUploadResponse, UPLOADED_PHOTO_RE } from '@dogui/shared';
import { Camera, Link2, Trash2 } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { errorMessage } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';
import { prepareDishPhoto } from '@/lib/photo';
import { DishPhoto } from './DishPhoto';
import { ErrorText, TextInput } from './ui';

/**
 * Foto del plato: se toma con la cámara o se elige de la galería (la app la recorta, la achica y
 * la sube), o se pega un enlace https como alternativa.
 */
export function PhotoPicker({
  value,
  name,
  onChange,
}: {
  value: string;
  name: string;
  onChange(url: string): void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showLink, setShowLink] = useState(() => value !== '' && !UPLOADED_PHOTO_RE.test(value));
  const linkId = useId();

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const blob = await prepareDishPhoto(file);
      const body = new FormData();
      body.append('foto', blob, blob.type === 'image/webp' ? 'foto.webp' : 'foto.jpg');
      const res = await apiFetch<MediaUploadResponse>('/media', {
        method: 'POST',
        body,
        timeoutMs: 60_000,
      });
      onChange(res.url);
      setShowLink(false);
    } catch (e) {
      setError(errorMessage(e, 'No se pudo subir la foto.'));
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <span className="font-semibold">Foto</span>
      <div className="flex items-center gap-3">
        <DishPhoto url={value.trim() || null} name={name || 'el plato'} size="lg" />
        <div className="flex flex-1 flex-col gap-2">
          <button
            type="button"
            className="btn-secondary justify-start text-base"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            <Camera className="h-5 w-5" aria-hidden />
            {busy ? 'Subiendo…' : value ? 'Cambiar foto' : 'Tomar o elegir foto'}
          </button>
          <div className="flex gap-2">
            {value && (
              <button
                type="button"
                className="btn px-3 text-base text-red-300 hover:bg-red-950"
                disabled={busy}
                onClick={() => {
                  onChange('');
                  setShowLink(false);
                }}
              >
                <Trash2 className="h-5 w-5" aria-hidden />
                Quitar
              </button>
            )}
            {!showLink && (
              <button
                type="button"
                className="btn px-3 text-base text-slate-300 hover:bg-slate-800"
                onClick={() => setShowLink(true)}
              >
                <Link2 className="h-5 w-5" aria-hidden />
                Usar un enlace
              </button>
            )}
          </div>
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => void pick(e.target.files?.[0])}
      />
      {showLink && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={linkId} className="text-sm text-slate-400">
            Enlace de la foto (https://…)
          </label>
          <TextInput
            id={linkId}
            type="url"
            value={UPLOADED_PHOTO_RE.test(value) ? '' : value}
            placeholder="https://…"
            onChange={(e) => onChange(e.target.value)}
          />
        </div>
      )}
      <p className="text-sm text-slate-400">
        La app la recorta en cuadrado y la achica antes de subirla.
      </p>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

import { type MediaUploadResponse } from '@dogui/shared';
import { ImagePlus, Star, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { errorMessage } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';
import { prepareDishPhoto } from '@/lib/photo';
import { ErrorText } from './ui';

async function uploadPhoto(file: File): Promise<string> {
  const blob = await prepareDishPhoto(file);
  const body = new FormData();
  body.append('foto', blob, blob.type === 'image/webp' ? 'foto.webp' : 'foto.jpg');
  const res = await apiFetch<MediaUploadResponse>('/media', {
    method: 'POST',
    body,
    timeoutMs: 60_000,
  });
  return res.url;
}

/**
 * Más fotos de un producto (además de la principal): se eligen varias a la vez de la galería, se
 * suben una por una y se pueden quitar o pasar a principal. La tienda online las muestra en la
 * ficha del producto.
 */
export function ExtraPhotosPicker({
  value,
  max,
  name,
  onChange,
  onMakeMain,
}: {
  value: string[];
  max: number;
  name: string;
  onChange(urls: string[]): void;
  /** Pasa esta foto a principal (la principal actual vuelve a la lista). */
  onMakeMain(url: string): void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const left = max - value.length;

  async function pick(files: FileList | null) {
    if (!files?.length) return;
    const chosen = [...files].slice(0, left);
    setError(
      files.length > left
        ? `Solo caben ${left} foto${left === 1 ? '' : 's'} más; se subieron las primeras.`
        : null,
    );
    let urls = value;
    try {
      for (const [i, f] of chosen.entries()) {
        setBusy(`Subiendo ${i + 1} de ${chosen.length}…`);
        urls = [...urls, await uploadPhoto(f)];
        onChange(urls);
      }
    } catch (e) {
      setError(errorMessage(e, 'No se pudo subir una de las fotos.'));
    } finally {
      setBusy(null);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <span className="font-semibold">
        Más fotos <span className="font-normal text-slate-400">(opcional, hasta {max})</span>
      </span>
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-3">
          {value.map((url, i) => (
            <li key={url} className="relative">
              <img
                src={url}
                alt={`${name}, foto ${i + 2}`}
                loading="lazy"
                className="h-24 w-24 rounded-xl bg-slate-800 object-cover ring-1 ring-slate-700"
              />
              <button
                type="button"
                className="absolute -right-2 -top-2 flex h-11 w-11 items-center justify-center"
                aria-label={`Quitar la foto ${i + 2}`}
                disabled={!!busy}
                onClick={() => onChange(value.filter((u) => u !== url))}
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-950 text-slate-100 ring-1 ring-slate-600">
                  <X className="h-4 w-4" aria-hidden />
                </span>
              </button>
              <button
                type="button"
                className="absolute -bottom-2 -left-2 flex h-11 w-11 items-center justify-center"
                aria-label={`Usar la foto ${i + 2} como principal`}
                title="Usar como principal"
                disabled={!!busy}
                onClick={() => onMakeMain(url)}
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-950 text-amber-300 ring-1 ring-slate-600">
                  <Star className="h-4 w-4" aria-hidden />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {left > 0 && (
        <button
          type="button"
          className="btn-secondary justify-start text-base"
          disabled={!!busy}
          onClick={() => inputRef.current?.click()}
        >
          <ImagePlus className="h-5 w-5" aria-hidden />
          {busy ?? (value.length ? 'Agregar más fotos' : 'Agregar fotos')}
        </button>
      )}
      <input
        ref={inputRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/heic,image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => void pick(e.target.files)}
      />
      <p className="text-sm text-slate-400">
        Puedes elegir varias a la vez. La estrella la pasa a foto principal.
      </p>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

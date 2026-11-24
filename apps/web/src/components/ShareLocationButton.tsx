import { Check, LocateFixed, X } from 'lucide-react';
import { type GeoPoint } from '@dogui/shared';
import { useState } from 'react';
import { currentPosition, geoErrorMessage } from '@/lib/geo';

/**
 * «Usar mi ubicación» al pedir a domicilio (opcional): el repartidor llega al punto exacto y el
 * cliente se ve en el mapa del seguimiento. Sirve en la tienda (estilo claro) y en la carta.
 */
export function ShareLocationButton({
  value,
  onChange,
  tone = 'claro',
}: {
  value: (GeoPoint & { accuracy?: number }) | null;
  onChange(p: (GeoPoint & { accuracy?: number }) | null): void;
  tone?: 'claro' | 'carta';
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const muted = tone === 'claro' ? 'text-slate-500' : 'text-carta-muted';
  const box =
    tone === 'claro'
      ? 'bg-white ring-1 ring-black/15'
      : 'bg-carta-line/[0.06] ring-1 ring-inset ring-carta-line/10';

  async function locate() {
    setBusy(true);
    setError(null);
    try {
      onChange(await currentPosition());
    } catch (e) {
      setError(geoErrorMessage(e as GeolocationPositionError | Error));
    } finally {
      setBusy(false);
    }
  }

  if (value) {
    return (
      <div className={`flex items-center gap-3 rounded-2xl px-4 py-3 ${box}`}>
        <Check className="h-5 w-5 shrink-0 text-emerald-500" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block font-bold">Ubicación agregada</span>
          <span className={`text-sm ${muted}`}>
            El repartidor llegará a este punto
            {value.accuracy ? ` (precisión ±${value.accuracy} m)` : ''}.
          </span>
        </span>
        <button
          type="button"
          onClick={() => onChange(null)}
          aria-label="Quitar mi ubicación"
          className="rounded-full p-2"
        >
          <X className="h-5 w-5" aria-hidden />
        </button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={() => void locate()}
        disabled={busy}
        className={`flex h-12 items-center justify-center gap-2 rounded-2xl font-bold disabled:opacity-60 ${box}`}
      >
        <LocateFixed className="h-5 w-5" aria-hidden />
        {busy ? 'Buscando tu ubicación…' : 'Usar mi ubicación actual (opcional)'}
      </button>
      <span className={`text-sm ${muted}`}>
        Solo si estás en el lugar de entrega. Se usa para este pedido.
      </span>
      {error && (
        <span role="alert" className="text-sm font-semibold text-red-500">
          {error}
        </span>
      )}
    </div>
  );
}

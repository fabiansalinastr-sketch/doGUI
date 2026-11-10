import { UtensilsCrossed } from 'lucide-react';
import { useState } from 'react';

/**
 * Foto de un plato en miniatura cuadrada. El espacio está reservado desde el inicio (nada salta
 * al cargar), la foto aparece con un fundido corto y, si no hay foto o no carga (por ejemplo sin
 * conexión), queda un ícono discreto en su lugar.
 */
export function DishPhoto({
  url,
  name,
  size = 'md',
}: {
  url: string | null;
  name: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  // El estado se guarda junto a la URL que lo produjo: si cambia la URL, vuelve a "cargando".
  const [loaded, setLoaded] = useState<{ url: string | null; ok: boolean } | null>(null);
  const state = loaded?.url !== url ? 'loading' : loaded.ok ? 'ok' : 'error';
  const box = size === 'lg' ? 'h-28 w-28' : size === 'sm' ? 'h-12 w-12' : 'h-16 w-16';
  const showImage = url && state !== 'error';

  return (
    <div
      className={`relative shrink-0 overflow-hidden rounded-xl bg-slate-800 ring-1 ring-inset ring-white/5 ${box}`}
    >
      {!showImage || state !== 'ok' ? (
        <UtensilsCrossed
          className="absolute inset-0 m-auto h-1/3 w-1/3 text-slate-600"
          aria-hidden
        />
      ) : null}
      {showImage && (
        <img
          key={url}
          src={url}
          alt={`Foto de ${name}`}
          loading="lazy"
          decoding="async"
          draggable={false}
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded({ url, ok: true })}
          onError={() => setLoaded({ url, ok: false })}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-200 ease-out ${
            state === 'ok' ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
    </div>
  );
}

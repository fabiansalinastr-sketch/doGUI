import { UtensilsCrossed } from 'lucide-react';
import { useState } from 'react';

/** Foto de plato para la carta del cliente: espacio reservado, fundido y respaldo sin foto. */
export function CartaPhoto({
  url,
  name,
  className,
  muted,
}: {
  url: string | null;
  name: string;
  className: string;
  muted?: boolean;
}) {
  const [state, setState] = useState<{ url: string | null; ok: boolean } | null>(null);
  const loaded = state?.url === url && state.ok;
  const failed = state?.url === url && !state.ok;
  return (
    <div className={`carta-photo relative shrink-0 overflow-hidden bg-carta-photo ${className}`}>
      {(!url || failed || !loaded) && (
        <UtensilsCrossed
          className="absolute inset-0 m-auto h-1/4 w-1/4 text-carta-faint/50"
          aria-hidden
        />
      )}
      {url && !failed && (
        <img
          key={url}
          src={url}
          alt={`Foto de ${name}`}
          loading="lazy"
          decoding="async"
          draggable={false}
          referrerPolicy="no-referrer"
          onLoad={() => setState({ url, ok: true })}
          onError={() => setState({ url, ok: false })}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ease-out ${
            loaded ? 'opacity-100' : 'opacity-0'
          } ${muted ? 'grayscale' : ''}`}
        />
      )}
    </div>
  );
}

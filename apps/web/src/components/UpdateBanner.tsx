import { RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { applyUpdate, onUpdateReady } from '@/lib/pwaUpdate';

/** «Hay una versión nueva»: aparece en cualquier pantalla y se aplica con un toque. */
export function UpdateBanner() {
  const [ready, setReady] = useState(false);
  useEffect(() => onUpdateReady(setReady), []);
  if (!ready) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-[60] mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-brand-600 px-4 py-3 text-white shadow-2xl"
    >
      <RefreshCw className="h-5 w-5 shrink-0" aria-hidden />
      <span className="flex-1 font-semibold">Hay una versión nueva de doGui.</span>
      <button
        type="button"
        onClick={applyUpdate}
        className="rounded-xl bg-white px-3 py-2 font-extrabold text-brand-700"
      >
        Actualizar
      </button>
    </div>
  );
}

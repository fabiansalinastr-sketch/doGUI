import { Check, ChevronDown, LayoutDashboard, Store } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { localesOf } from '@/auth/locales';
import { useAuth } from '@/auth/useAuth';
import { errorMessage } from '@/hooks/useApi';

/**
 * Selector de local en el encabezado: solo para el dueño que entró con su cuenta y tiene más de
 * un local. Cambiar de local no pide la contraseña otra vez.
 */
export function LocalSwitcher() {
  const { me, switchLocal } = useAuth();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (
        e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)
      )
        setOpen(false);
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', close);
    };
  }, [open]);

  const locales = localesOf(me);
  if (!me || me.user.role !== 'DUENO' || locales.length < 2) return null;

  async function go(id: string) {
    if (id === me!.restaurant.id) return setOpen(false);
    setBusy(id);
    setError(null);
    try {
      await switchLocal(id);
    } catch (e) {
      setError(errorMessage(e, 'No se pudo cambiar de local.'));
      setBusy(null);
    }
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="btn-secondary max-w-[9rem] px-3 text-base sm:max-w-[14rem]"
        title="Cambiar de local"
        aria-label={`Local actual: ${me.restaurant.name}. Cambiar de local`}
      >
        <Store className="h-5 w-5 shrink-0" aria-hidden />
        <span className="truncate">{me.restaurant.name}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Tus locales"
          className="absolute right-0 top-full z-50 mt-2 w-72 overflow-hidden rounded-2xl bg-slate-900 shadow-2xl ring-1 ring-slate-700"
        >
          <p className="px-4 pb-1 pt-3 text-sm text-slate-400">Tus locales</p>
          <ul>
            {locales.map((l) => {
              const current = l.id === me.restaurant.id;
              return (
                <li key={l.id}>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={l.suspended || busy !== null}
                    onClick={() => void go(l.id)}
                    className="flex min-h-touch w-full items-center gap-3 px-4 py-2 text-left hover:bg-slate-800 disabled:opacity-50"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{l.name}</span>
                      <span className="block text-sm text-slate-400">
                        {l.suspended
                          ? 'Suspendido'
                          : l.businessType === 'TIENDA'
                            ? 'Tienda'
                            : 'Restaurante'}
                        {busy === l.id && ' · Cambiando…'}
                      </span>
                    </span>
                    {current && <Check className="h-5 w-5 text-brand-400" aria-label="Actual" />}
                  </button>
                </li>
              );
            })}
          </ul>
          <Link
            to="/locales"
            onClick={() => setOpen(false)}
            className="flex min-h-touch items-center gap-2 border-t border-slate-800 px-4 font-medium text-slate-200 hover:bg-slate-800"
          >
            <LayoutDashboard className="h-5 w-5 text-slate-400" aria-hidden />
            Ventas de todos mis locales
          </Link>
          {error && (
            <p role="alert" className="px-4 pb-3 text-sm font-medium text-red-300">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

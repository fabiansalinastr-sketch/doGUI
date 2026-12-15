import { homeFor } from '@dogui/shared';
import { ConciergeBell, Package } from 'lucide-react';
import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { localesOf } from '@/auth/locales';
import { useAuth } from '@/auth/useAuth';
import { AppShell } from '@/components/AppShell';
import { ErrorText } from '@/components/ui';
import { errorMessage } from '@/hooks/useApi';
import { ConsolidatedSection } from './panel/ConsolidatedSection';

/**
 * «Mis locales»: tras entrar con su cuenta, el dueño con varios locales elige en cuál trabajar
 * (sin volver a escribir la contraseña) y ve las ventas de todos juntos.
 */
export function LocalesPage() {
  const { me, switchLocal } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!me) return null;
  const locales = localesOf(me);
  if (locales.length < 2) {
    return <Navigate to={homeFor(me.user.role, me.restaurant.businessType)} replace />;
  }

  async function enter(id: string) {
    setError(null);
    if (id === me!.restaurant.id) {
      navigate(homeFor(me!.user.role, me!.restaurant.businessType));
      return;
    }
    setBusy(id);
    try {
      await switchLocal(id);
    } catch (e) {
      setError(errorMessage(e, 'No se pudo cambiar de local.'));
      setBusy(null);
    }
  }

  return (
    <AppShell title="Mis locales">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-5">
        <section aria-labelledby="elegir" className="flex flex-col gap-3">
          <h2 id="elegir" className="text-xl font-bold">
            ¿En qué local trabajas ahora?
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {locales.map((l) => {
              const current = l.id === me.restaurant.id;
              const Icon = l.businessType === 'TIENDA' ? Package : ConciergeBell;
              return (
                <button
                  key={l.id}
                  type="button"
                  disabled={l.suspended || busy !== null}
                  onClick={() => void enter(l.id)}
                  className={`flex items-center gap-3 rounded-2xl bg-slate-900 p-4 text-left ring-1 transition-colors hover:ring-slate-500 disabled:opacity-50 ${current ? 'ring-brand-500' : 'ring-slate-800'}`}
                >
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-brand-400">
                    <Icon className="h-6 w-6" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-lg font-bold">{l.name}</span>
                    <span className="block text-sm text-slate-400">
                      {l.businessType === 'TIENDA' ? 'Tienda' : 'Restaurante'}
                      {l.suspended && ' · suspendido'}
                    </span>
                  </span>
                  <span className="shrink-0 text-sm font-semibold text-slate-300">
                    {busy === l.id ? 'Entrando…' : current ? 'Estás aquí' : 'Entrar'}
                  </span>
                </button>
              );
            })}
          </div>
          {error && <ErrorText>{error}</ErrorText>}
        </section>
        <ConsolidatedSection />
      </div>
    </AppShell>
  );
}

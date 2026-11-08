import { ROLE_LABELS } from '@dogui/shared';
import { type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';

/** Encabezado común: restaurante, usuario y "Cambiar usuario" (vuelve al PIN). */
export function AppShell({ title, children }: { title: string; children: ReactNode }) {
  const { me, device, logout } = useAuth();
  const navigate = useNavigate();
  if (!me) return null;

  async function onExit() {
    await logout();
    navigate(device ? '/pin' : '/login', { replace: true });
  }

  return (
    <div className="flex flex-1 flex-col">
      <header className="sticky top-0 z-40 flex items-center gap-3 border-b border-slate-800 bg-slate-950/95 px-4 py-2 backdrop-blur">
        <img src="/icon.svg" alt="" className="h-9 w-9" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold uppercase tracking-wide text-brand-500">
            {me.restaurant.name}
          </p>
          <h1 className="truncate text-lg font-bold leading-tight">{title}</h1>
        </div>
        <div className="hidden text-right sm:block">
          <p className="font-semibold leading-tight">{me.user.name}</p>
          <p className="text-sm text-slate-400">{ROLE_LABELS[me.user.role]}</p>
        </div>
        <button type="button" onClick={onExit} className="btn-secondary text-base">
          {device ? 'Cambiar usuario' : 'Salir'}
        </button>
      </header>
      <main className="flex flex-1 flex-col">{children}</main>
    </div>
  );
}

/** Contenido provisional de las pantallas que llegan en etapas posteriores. */
export function ComingSoon({ what, stage }: { what: string; stage: number }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 text-center">
      <p className="text-2xl font-bold">{what}</p>
      <p className="text-slate-400">Se construye en la etapa {stage}.</p>
    </div>
  );
}

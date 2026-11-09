import { ROLE_LABELS } from '@dogui/shared';
import { LogOut, Users } from 'lucide-react';
import { type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { LogoMark } from '@/components/Brand';
import { useOnline } from '@/lib/network';
import { useOutbox } from '@/offline/outbox';

/** Encabezado común: restaurante, usuario y "Cambiar usuario" (vuelve al PIN). */
export function AppShell({ title, children }: { title: string; children: ReactNode }) {
  const { me, device, logout } = useAuth();
  const navigate = useNavigate();
  const { entries } = useOutbox();
  const online = useOnline();
  if (!me) return null;

  async function onExit() {
    const mine = entries.filter((e) => e.userId === me!.user.id).length;
    const warnings: string[] = [];
    if (!online) {
      warnings.push(
        'No hay conexión: nadie podrá volver a entrar con su PIN en este dispositivo hasta que vuelva la conexión.',
      );
    }
    if (mine > 0) {
      warnings.push(
        `Tienes ${mine} envío(s) sin registrar. Quedarán guardados y se enviarán cuando vuelvas a entrar con tu PIN.`,
      );
    }
    if (
      warnings.length > 0 &&
      !window.confirm(`${warnings.join('\n\n')}\n\n¿Salir de todos modos?`)
    ) {
      return;
    }
    await logout();
    navigate(device ? '/pin' : '/login', { replace: true });
  }

  return (
    <div className="flex flex-1 flex-col">
      <header className="sticky top-0 z-40 flex items-center gap-3 border-b border-slate-800 bg-slate-950/95 px-4 py-2 backdrop-blur">
        <LogoMark className="h-9 w-9" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-bold leading-tight">{title}</h1>
          <p className="truncate text-sm leading-tight text-slate-400">{me.restaurant.name}</p>
        </div>
        <div className="hidden text-right sm:block">
          <p className="font-semibold leading-tight">{me.user.name}</p>
          <p className="text-sm text-slate-400">{ROLE_LABELS[me.user.role]}</p>
        </div>
        <button type="button" onClick={onExit} className="btn-secondary px-4 text-base">
          {device ? (
            <Users className="h-5 w-5" aria-hidden />
          ) : (
            <LogOut className="h-5 w-5" aria-hidden />
          )}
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

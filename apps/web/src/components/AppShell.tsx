import { plural, homeFor, ROLE_LABELS } from '@dogui/shared';
import { ArrowLeft, ChefHat, House, LayoutGrid, LogOut, Users } from 'lucide-react';
import { type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { LogoMark } from '@/components/Brand';
import { useOnline } from '@/lib/network';
import { useOutbox } from '@/offline/outbox';
import { getSupport, setSupport } from '@/lib/support';
import { WebOrdersButton } from '@/components/WebOrdersButton';
import { SubscriptionNotice } from '@/components/SubscriptionNotice';
import { LocalSwitcher } from '@/components/LocalSwitcher';

/** Encabezado común: restaurante, usuario y "Cambiar usuario" (vuelve al PIN). */
export function AppShell({ title, children }: { title: string; children: ReactNode }) {
  const { me, device, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { entries } = useOutbox();
  const online = useOnline();
  if (!me) return null;
  const home = homeFor(me.user.role, me.restaurant.businessType);
  // Supervisor: Mesas y Cocina son sus dos pantallas principales.
  const isHome = pathname === home || (me.user.role === 'SUPERVISOR' && pathname === '/cocina');

  /** Vuelve a la pantalla anterior; si se entró directo (sin historial), al inicio del rol. */
  function goBack() {
    if (window.history.length > 1 && (window.history.state as { idx?: number } | null)?.idx) {
      navigate(-1);
    } else {
      navigate(home, { replace: true });
    }
  }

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
        `Tienes ${plural(mine, 'envío', 'envíos')} sin registrar. Quedarán guardados y se enviarán cuando vuelvas a entrar con tu PIN.`,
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

  const support = me.user.role === 'DUENO' ? getSupport() : null;

  async function backToPlatform() {
    await logout();
    setSupport(null);
    navigate('/plataforma', { replace: true });
  }

  return (
    <div className="flex flex-1 flex-col">
      {support && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950"
        >
          <span className="mr-auto">
            Modo soporte: estás en «{support.business}» como dueño, desde la plataforma (queda
            registrado).
          </span>
          <button
            type="button"
            onClick={() => void backToPlatform()}
            className="rounded-lg bg-slate-950 px-3 py-1.5 text-amber-200 hover:bg-slate-800"
          >
            Volver a la plataforma
          </button>
        </div>
      )}
      {/* Solo en su pantalla de inicio: durante el servicio no estorba. */}
      {me.user.role === 'DUENO' && isHome && <SubscriptionNotice me={me} />}
      <header className="sticky top-0 z-40 flex items-center gap-2 border-b border-slate-800 bg-slate-950/95 px-4 py-2 backdrop-blur">
        {/* En celular el logo cede su espacio al título: siempre se ve en qué mesa se está. */}
        <LogoMark className="hidden h-9 w-9 shrink-0 sm:block" />
        <div className="min-w-0 flex-1">
          <h1 className="line-clamp-2 text-[15px] font-bold leading-tight sm:truncate sm:text-lg">
            {title}
          </h1>
          <p className="hidden truncate text-sm leading-tight text-slate-400 sm:block">
            {me.restaurant.name}
          </p>
        </div>
        <div className="hidden text-right sm:block">
          <p className="font-semibold leading-tight">{me.user.name}</p>
          <p className="text-sm text-slate-400">{ROLE_LABELS[me.user.role]}</p>
        </div>
        {me.user.role === 'SUPERVISOR' && (
          <nav className="flex gap-1" aria-label="Pantallas del supervisor">
            {(
              [
                ['/mesero', 'Mesas', LayoutGrid],
                ['/cocina', 'Cocina', ChefHat],
              ] as const
            ).map(([to, label, Icon]) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/mesero'}
                className={({ isActive }) =>
                  `${isActive ? 'btn-selected' : 'btn-secondary'} px-3 text-base`
                }
              >
                <Icon className="h-5 w-5" aria-hidden />
                <span className="hidden sm:inline">{label}</span>
              </NavLink>
            ))}
          </nav>
        )}
        <LocalSwitcher />
        {me.restaurant.businessType !== 'TIENDA' &&
          ['DUENO', 'CAJERO', 'MESERO', 'SUPERVISOR'].includes(me.user.role) && <WebOrdersButton />}
        {/* El dueño salta entre mesero, cocina, caja y administración: un toque lo lleva a su panel. */}
        {me.user.role === 'DUENO' && pathname !== home && (
          <NavLink
            to={home}
            className="btn-secondary px-3 text-base"
            aria-label="Ir al inicio del dueño"
            title="Inicio"
          >
            <House className="h-5 w-5" aria-hidden />
            <span className="hidden md:inline">Inicio</span>
          </NavLink>
        )}
        {!isHome && (
          <button
            type="button"
            onClick={goBack}
            className="btn-secondary px-3 text-base"
            aria-label="Regresar"
            title="Regresar"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden />
            <span className="hidden md:inline">Regresar</span>
          </button>
        )}
        <button
          type="button"
          onClick={onExit}
          className="btn-secondary px-3 text-base sm:px-4"
          aria-label={device ? 'Cambiar usuario' : 'Salir'}
        >
          {device ? (
            <Users className="h-5 w-5" aria-hidden />
          ) : (
            <LogOut className="h-5 w-5" aria-hidden />
          )}
          <span className="hidden sm:inline">{device ? 'Cambiar usuario' : 'Salir'}</span>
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

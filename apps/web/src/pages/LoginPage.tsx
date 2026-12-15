import { homeFor } from '@dogui/shared';
import { ArrowLeft, ConciergeBell, type LucideIcon, Package } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { localesOf } from '@/auth/locales';
import { useAuth } from '@/auth/useAuth';
import { Splash } from '@/components/Splash';
import { ApiError } from '@/lib/api';

type Mode = 'RESTAURANTE' | 'TIENDA';

// Mismos colores que el resto de la app: grafito y el naranja de la marca como único acento.
const MODES: Record<Mode, { title: string; hint: string; Icon: LucideIcon }> = {
  RESTAURANTE: {
    title: 'Restaurante',
    hint: 'Mesas, cocina, carta QR y caja',
    Icon: ConciergeBell,
  },
  TIENDA: { title: 'Inventario', hint: 'Tienda, stock, ventas y etiquetas', Icon: Package },
};
const TONE = 'bg-slate-800 text-brand-400 ring-1 ring-inset ring-slate-700';

const LAST_MODE = 'dogui.ingreso.modo';

function readLastMode(): Mode | null {
  try {
    const v = localStorage.getItem(LAST_MODE);
    return v === 'RESTAURANTE' || v === 'TIENDA' ? v : null;
  } catch {
    return null;
  }
}

/**
 * Entrada del dueño: la marca, las dos áreas de doGui (Restaurante e Inventario) y luego el
 * ingreso con correo y contraseña. La opción elegida solo orienta: al ingresar, cada dueño llega
 * a la pantalla de SU negocio (restaurante o tienda).
 */
export function LoginPage() {
  const { status, me, device, login } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const last = readLastMode();

  if (status === 'cargando') return <Splash />;
  if (me) {
    const to =
      localesOf(me).length > 1 ? '/locales' : homeFor(me.user.role, me.restaurant.businessType);
    return <Navigate to={to} replace />;
  }

  function choose(m: Mode) {
    setMode(m);
    setError(null);
    try {
      localStorage.setItem(LAST_MODE, m);
    } catch {
      /* sin almacenamiento: no se recuerda la opción */
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const session = await login(email, password);
      // Con varios locales, primero elige en cuál trabajar. Si no, «/» lleva a la pantalla de
      // inicio que corresponde al negocio y al rol.
      navigate(localesOf(session).length > 1 ? '/locales' : '/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo iniciar sesión.');
    } finally {
      setBusy(false);
    }
  }

  const chosen = mode ? MODES[mode] : null;

  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-slate-950 text-slate-100">
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-8 px-5 py-10">
        <header className="login-rise flex flex-col items-center gap-4">
          <img
            src="/brand/dogui-icono-oscuro.svg"
            alt=""
            draggable={false}
            className={`rounded-[22.5%] shadow-[0_12px_32px_rgba(0,0,0,0.5)] transition-all duration-300 ease-out ${mode ? 'h-20 w-20' : 'h-32 w-32 sm:h-36 sm:w-36'}`}
          />
          <h1>
            <img
              src="/brand/dogui-nombre-claro.svg"
              alt="doGui"
              draggable={false}
              className={`w-auto transition-all duration-300 ease-out ${mode ? 'h-9' : 'h-14 sm:h-16'}`}
            />
          </h1>
        </header>

        {!chosen ? (
          <section className="login-rise flex w-full flex-col gap-4 [animation-delay:80ms]">
            <p className="text-center text-slate-400">¿A qué quieres entrar?</p>
            <div className="grid grid-cols-2 gap-3 sm:gap-4">
              {(Object.keys(MODES) as Mode[]).map((m) => {
                const { title, hint, Icon } = MODES[m];
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => choose(m)}
                    className="group flex flex-col items-center gap-3 rounded-3xl bg-slate-900 p-5 text-center ring-1 ring-slate-800 transition-[transform,box-shadow] duration-200 ease-out hover:-translate-y-0.5 hover:ring-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 active:scale-[0.98]"
                  >
                    <span
                      className={`flex h-16 w-16 items-center justify-center rounded-2xl ${TONE} transition-transform duration-200 ease-out group-hover:scale-105`}
                    >
                      <Icon className="h-9 w-9" strokeWidth={1.75} aria-hidden />
                    </span>
                    <span className="text-lg font-bold leading-tight">{title}</span>
                    <span className="text-sm leading-snug text-slate-400">{hint}</span>
                    {last === m && (
                      <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs font-medium text-slate-300">
                        La última vez
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        ) : (
          <section className="login-rise flex w-full flex-col gap-5">
            <div className="flex items-center gap-3 rounded-2xl bg-slate-900 p-3 ring-1 ring-slate-800">
              <span
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${TONE}`}
              >
                <chosen.Icon className="h-6 w-6" strokeWidth={1.75} aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-bold leading-tight">{chosen.title}</p>
                <p className="truncate text-sm text-slate-400">Acceso del dueño</p>
              </div>
              <button
                type="button"
                onClick={() => setMode(null)}
                className="flex min-h-touch items-center gap-1 rounded-xl px-3 text-sm font-medium text-slate-300 hover:bg-slate-800 hover:text-slate-100"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden /> Cambiar
              </button>
            </div>

            <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
              <label className="flex flex-col gap-1.5">
                <span className="font-medium text-slate-200">Correo</span>
                <input
                  type="email"
                  autoComplete="username"
                  inputMode="email"
                  required
                  autoFocus
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="min-h-touch rounded-xl border border-slate-700 bg-slate-900 px-4 text-lg text-slate-100 outline-none transition-colors placeholder:text-slate-500 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="font-medium text-slate-200">Contraseña</span>
                <input
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="min-h-touch rounded-xl border border-slate-700 bg-slate-900 px-4 text-lg text-slate-100 outline-none transition-colors placeholder:text-slate-500 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30"
                />
              </label>
              <p className="min-h-[1.5rem] font-medium text-red-300" role="alert">
                {error}
              </p>
              <button
                type="submit"
                disabled={busy || !email || !password}
                className="btn-primary px-6"
              >
                {busy ? 'Ingresando…' : 'Ingresar'}
              </button>
            </form>
          </section>
        )}

        {device ? (
          <Link
            to="/pin"
            className="text-sm font-medium text-slate-300 underline-offset-4 hover:underline"
          >
            Entrar con PIN (personal)
          </Link>
        ) : (
          <p className="max-w-xs text-center text-sm text-slate-400">
            ¿Eres mesero, cocina, cajero o supervisor? Entra con tu PIN en un equipo que el dueño
            haya vinculado.
          </p>
        )}
      </main>

      <footer className="pb-8 pt-2 text-center">
        <p className="text-[13px] font-medium tracking-[0.22em] text-slate-400 sm:text-sm">
          INNOVA <span className="text-brand-500">•</span> CONECTA{' '}
          <span className="text-brand-500">•</span> GESTIONA
        </p>
      </footer>
    </div>
  );
}

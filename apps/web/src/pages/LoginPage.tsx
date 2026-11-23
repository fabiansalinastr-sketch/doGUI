import { homeFor } from '@dogui/shared';
import { ArrowLeft, ConciergeBell, type LucideIcon, Package } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { Splash } from '@/components/Splash';
import { ApiError } from '@/lib/api';

type Mode = 'RESTAURANTE' | 'TIENDA';

const MODES: Record<
  Mode,
  { title: string; hint: string; Icon: LucideIcon; tone: string; ring: string }
> = {
  RESTAURANTE: {
    title: 'Restaurante',
    hint: 'Mesas, cocina, carta QR y caja',
    Icon: ConciergeBell,
    tone: 'bg-[#0b2a57] text-white',
    ring: 'hover:ring-[#0b2a57] focus-visible:ring-[#0b2a57]',
  },
  TIENDA: {
    title: 'Inventario',
    hint: 'Tienda, stock, ventas y etiquetas',
    Icon: Package,
    tone: 'bg-[#ef6210] text-white',
    ring: 'hover:ring-[#ef6210] focus-visible:ring-[#ef6210]',
  },
};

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
  if (me) return <Navigate to={homeFor(me.user.role, me.restaurant.businessType)} replace />;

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
      await login(email, password);
      // «/» lleva a la pantalla de inicio que corresponde al negocio y al rol.
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo iniciar sesión.');
    } finally {
      setBusy(false);
    }
  }

  const chosen = mode ? MODES[mode] : null;

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-white text-[#0b2a57]">
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-8 px-5 py-10">
        <header className="login-rise flex flex-col items-center gap-4">
          <img
            src="/brand/dogui-icono.svg"
            alt=""
            draggable={false}
            className={`rounded-[22.5%] shadow-[0_10px_28px_rgba(11,42,87,0.16),0_0_0_1px_rgba(11,42,87,0.06)] transition-all duration-300 ease-out ${mode ? 'h-20 w-20' : 'h-32 w-32 sm:h-36 sm:w-36'}`}
          />
          <h1>
            <img
              src="/brand/dogui-nombre.svg"
              alt="doGui"
              draggable={false}
              className={`w-auto transition-all duration-300 ease-out ${mode ? 'h-9' : 'h-14 sm:h-16'}`}
            />
          </h1>
        </header>

        {!chosen ? (
          <section className="login-rise flex w-full flex-col gap-4 [animation-delay:80ms]">
            <p className="text-center font-semibold text-slate-500">¿A qué quieres entrar?</p>
            <div className="grid grid-cols-2 gap-3 sm:gap-4">
              {(Object.keys(MODES) as Mode[]).map((m) => {
                const { title, hint, Icon, tone, ring } = MODES[m];
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => choose(m)}
                    className={`group flex flex-col items-center gap-3 rounded-3xl bg-white p-5 text-center shadow-[0_6px_24px_rgba(11,42,87,0.10)] ring-1 ring-slate-200 transition-[transform,box-shadow] duration-200 ease-out hover:-translate-y-0.5 hover:shadow-[0_10px_30px_rgba(11,42,87,0.16)] hover:ring-2 focus-visible:outline-none focus-visible:ring-2 active:scale-[0.98] ${ring}`}
                  >
                    <span
                      className={`flex h-16 w-16 items-center justify-center rounded-2xl ${tone} transition-transform duration-200 ease-out group-hover:scale-105`}
                    >
                      <Icon className="h-9 w-9" strokeWidth={1.75} aria-hidden />
                    </span>
                    <span className="text-lg font-extrabold leading-tight">{title}</span>
                    <span className="text-sm leading-snug text-slate-500">{hint}</span>
                    {last === m && (
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-500">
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
            <div className="flex items-center gap-3 rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200">
              <span
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${chosen.tone}`}
              >
                <chosen.Icon className="h-6 w-6" strokeWidth={1.75} aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-extrabold leading-tight">{chosen.title}</p>
                <p className="truncate text-sm text-slate-500">Acceso del dueño</p>
              </div>
              <button
                type="button"
                onClick={() => setMode(null)}
                className="flex min-h-touch items-center gap-1 rounded-xl px-3 text-sm font-bold text-slate-500 hover:bg-slate-100 hover:text-[#0b2a57]"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden /> Cambiar
              </button>
            </div>

            <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
              <label className="flex flex-col gap-1.5">
                <span className="font-bold">Correo</span>
                <input
                  type="email"
                  autoComplete="username"
                  inputMode="email"
                  required
                  autoFocus
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="min-h-touch rounded-xl border border-slate-300 bg-white px-4 text-lg text-[#0b2a57] outline-none transition-colors placeholder:text-slate-400 focus:border-[#ef6210] focus:ring-2 focus:ring-[#ef6210]/25"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="font-bold">Contraseña</span>
                <input
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="min-h-touch rounded-xl border border-slate-300 bg-white px-4 text-lg text-[#0b2a57] outline-none transition-colors focus:border-[#ef6210] focus:ring-2 focus:ring-[#ef6210]/25"
                />
              </label>
              <p className="min-h-[1.5rem] font-semibold text-red-600" role="alert">
                {error}
              </p>
              <button
                type="submit"
                disabled={busy || !email || !password}
                className="min-h-touch rounded-xl bg-[#ef6210] px-6 text-lg font-extrabold text-white shadow-[0_6px_18px_rgba(239,98,16,0.35)] transition-[transform,background-color] duration-150 ease-out hover:bg-[#d9560c] active:scale-[0.98] disabled:opacity-50 disabled:shadow-none"
              >
                {busy ? 'Ingresando…' : 'Ingresar'}
              </button>
            </form>
          </section>
        )}

        {device ? (
          <Link
            to="/pin"
            className="text-sm font-bold text-slate-500 underline-offset-4 hover:underline"
          >
            Entrar con PIN (personal)
          </Link>
        ) : (
          <p className="max-w-xs text-center text-sm text-slate-500">
            ¿Eres mesero, cocina, cajero o supervisor? Entra con tu PIN en un equipo que el dueño
            haya vinculado.
          </p>
        )}
      </main>

      <footer className="pb-8 pt-2 text-center">
        <p className="text-[13px] font-extrabold tracking-[0.22em] text-[#0b2a57] sm:text-sm">
          INNOVA <span className="text-[#ef6210]">•</span> CONECTA{' '}
          <span className="text-[#ef6210]">•</span> GESTIONA
        </p>
      </footer>
    </div>
  );
}

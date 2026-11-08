import { APP_NAME, ROLE_HOME } from '@dogui/shared';
import { type FormEvent, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { Splash } from '@/components/Splash';
import { ApiError } from '@/lib/api';

export function LoginPage() {
  const { status, me, device, login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (status === 'cargando') return <Splash />;
  if (me) return <Navigate to={ROLE_HOME[me.user.role]} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const role = await login(email, password);
      navigate(ROLE_HOME[role], { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo iniciar sesión.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-8 px-4 py-10">
      <header className="flex items-center gap-4">
        <img src="/icon.svg" alt="" className="h-14 w-14" />
        <div>
          <h1 className="text-3xl font-black tracking-tight">{APP_NAME}</h1>
          <p className="text-slate-400">Acceso del dueño</p>
        </div>
      </header>

      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <label className="flex flex-col gap-2">
          <span className="font-semibold">Correo</span>
          <input
            type="email"
            autoComplete="username"
            inputMode="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="min-h-touch rounded-xl border border-slate-700 bg-slate-900 px-4 text-lg outline-none focus:border-brand-500"
          />
        </label>
        <label className="flex flex-col gap-2">
          <span className="font-semibold">Contraseña</span>
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="min-h-touch rounded-xl border border-slate-700 bg-slate-900 px-4 text-lg outline-none focus:border-brand-500"
          />
        </label>
        <p className="min-h-[1.5rem] font-semibold text-red-400" role="alert">
          {error}
        </p>
        <button type="submit" className="btn-primary" disabled={busy || !email || !password}>
          {busy ? 'Ingresando…' : 'Ingresar'}
        </button>
      </form>

      {device ? (
        <Link to="/pin" className="btn text-base text-slate-400 hover:text-slate-200">
          Volver al ingreso con PIN
        </Link>
      ) : (
        <p className="text-center text-sm text-slate-500">
          ¿Eres mesero, cocina o cajero? Pide al dueño que vincule este dispositivo para entrar con
          tu PIN.
        </p>
      )}
    </main>
  );
}

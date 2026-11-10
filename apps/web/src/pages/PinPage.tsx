import { ROLE_HOME } from '@dogui/shared';
import { useCallback, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { PinPad } from '@/components/PinPad';
import { Wordmark } from '@/components/Brand';
import { Splash } from '@/components/Splash';
import { ApiError } from '@/lib/api';

export function PinPage() {
  const { status, me, device, pinLogin } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const lockedForIdle = (location.state as { reason?: string } | null)?.reason === 'inactividad';
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = useCallback(
    async (pin: string) => {
      setBusy(true);
      setError(null);
      try {
        const role = await pinLogin(pin);
        navigate(ROLE_HOME[role], { replace: true });
        return true;
      } catch (e) {
        setError(e instanceof ApiError || e instanceof Error ? e.message : 'No se pudo ingresar.');
        return false;
      } finally {
        setBusy(false);
      }
    },
    [pinLogin, navigate],
  );

  if (status === 'cargando') return <Splash />;
  if (me) return <Navigate to={ROLE_HOME[me.user.role]} replace />;
  if (!device) return <Navigate to="/login" replace />;

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-8 px-4 py-8">
      <header className="flex flex-col items-center gap-5 text-center">
        <Wordmark size="md" />
        <div>
          <h1 className="text-3xl font-bold">Ingresa tu PIN</h1>
          <p className="mt-1 text-slate-400">
            {device.restaurantName} · {device.deviceName}
          </p>
        </div>
      </header>

      {lockedForIdle && !error && (
        <p className="rounded-xl bg-slate-900 px-4 py-2 text-center text-slate-300" role="status">
          Se cerró la sesión por inactividad. Ingresa tu PIN para continuar.
        </p>
      )}

      <PinPad disabled={busy} onComplete={submit} />

      <p className="min-h-[1.75rem] text-center text-lg font-semibold text-red-400" role="alert">
        {error}
      </p>

      <Link to="/login" className="btn text-base text-slate-400 hover:text-slate-200">
        Soy el dueño: entrar con correo
      </Link>
    </main>
  );
}

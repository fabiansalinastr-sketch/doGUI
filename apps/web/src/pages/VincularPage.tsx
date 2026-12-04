import { type FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { AppShell } from '@/components/AppShell';
import { ApiError } from '@/lib/api';

const SUGGESTIONS = ['Tablet Cocina', 'Tablet Parrilla', 'Celular meseros', 'Caja'];
const STORE_SUGGESTIONS = ['Caja', 'Caja 2', 'Celular repartidor', 'Tablet mostrador'];

export function VincularPage() {
  const { linkDevice, device, me } = useAuth();
  const store = me?.restaurant.businessType === 'TIENDA';
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await linkDevice(name.trim());
      navigate('/pin', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo vincular el dispositivo.');
      setBusy(false);
    }
  }

  return (
    <AppShell title="Vincular dispositivo">
      <div className="mx-auto flex w-full max-w-lg flex-col gap-6 px-4 py-8">
        <div className="space-y-2 text-slate-300">
          <p>
            {store
              ? 'Vincula este equipo (computador de caja, celular de un repartidor) para que tu personal entre solo con su PIN de 4 dígitos.'
              : 'Vincula este equipo (tablet de cocina, celular de meseros o repartidores, computador de caja) para que tu personal entre solo con su PIN de 4 dígitos.'}
          </p>
          <p className="text-slate-400">
            Al vincularlo se cierra tu sesión en este equipo. Puedes desvincularlo cuando quieras
            desde Administración → Dispositivos.
          </p>
          {device && (
            <p className="rounded-xl bg-amber-500/10 p-3 text-amber-300">
              Este equipo ya está vinculado como «{device.deviceName}». Si continúas, se reemplaza.
            </p>
          )}
        </div>

        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <label className="flex flex-col gap-2">
            <span className="font-semibold">Nombre del dispositivo</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              placeholder={store ? 'Ej.: Caja' : 'Ej.: Tablet Cocina'}
              className="min-h-touch rounded-xl border border-slate-700 bg-slate-900 px-4 text-lg outline-none focus:border-brand-500"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            {(store ? STORE_SUGGESTIONS : SUGGESTIONS).map((s) => (
              <button
                key={s}
                type="button"
                className="btn-secondary text-base"
                onClick={() => setName(s)}
              >
                {s}
              </button>
            ))}
          </div>
          <p className="min-h-[1.5rem] font-semibold text-red-400" role="alert">
            {error}
          </p>
          <div className="flex gap-3">
            <Link to="/admin/dispositivos" className="btn-secondary flex-1">
              Cancelar
            </Link>
            <button
              type="submit"
              className="btn-primary flex-1"
              disabled={busy || name.trim().length < 2}
            >
              {busy ? 'Vinculando…' : 'Vincular'}
            </button>
          </div>
        </form>
      </div>
    </AppShell>
  );
}

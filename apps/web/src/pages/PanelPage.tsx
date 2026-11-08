import { type DeviceDto } from '@dogui/shared';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppShell, ComingSoon } from '@/components/AppShell';
import { apiFetch, ApiError } from '@/lib/api';

const VIEWS = [
  { to: '/admin/menu', label: 'Administrar menú, mesas y usuarios' },
  { to: '/mesero', label: 'Vista mesero' },
  { to: '/cocina', label: 'Vista cocina' },
  { to: '/caja', label: 'Vista caja' },
];

function formatWhen(iso: string | null): string {
  if (!iso) return 'nunca';
  return new Intl.DateTimeFormat('es-EC', {
    timeZone: 'America/Guayaquil',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(iso));
}

function DevicesSection() {
  const [devices, setDevices] = useState<DeviceDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setDevices(await apiFetch<DeviceDto[]>('/devices'));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudieron cargar los dispositivos.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function revoke(d: DeviceDto) {
    if (!window.confirm(`¿Desvincular «${d.name}»? Se cerrarán las sesiones abiertas en él.`))
      return;
    try {
      await apiFetch(`/devices/${d.id}`, { method: 'DELETE' });
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo desvincular.');
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-slate-900 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">Dispositivos vinculados</h2>
        <Link to="/vincular" className="btn-primary text-base">
          Vincular este dispositivo
        </Link>
      </div>
      {error && <p className="font-semibold text-red-400">{error}</p>}
      {devices === null ? (
        <p className="text-slate-400">Cargando…</p>
      ) : devices.length === 0 ? (
        <p className="text-slate-400">
          Aún no hay dispositivos. Vincula la tablet de cocina y el celular de los meseros para que
          entren con su PIN.
        </p>
      ) : (
        <ul className="divide-y divide-slate-800">
          {devices.map((d) => (
            <li key={d.id} className="flex items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className={`font-semibold ${d.revokedAt ? 'text-slate-500 line-through' : ''}`}>
                  {d.name}
                </p>
                <p className="text-sm text-slate-400">
                  Vinculado por {d.linkedBy} · último uso: {formatWhen(d.lastSeenAt)}
                </p>
              </div>
              {d.revokedAt ? (
                <span className="text-sm text-slate-500">Desvinculado</span>
              ) : (
                <button type="button" className="btn-secondary text-base" onClick={() => revoke(d)}>
                  Desvincular
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function PanelPage() {
  return (
    <AppShell title="Panel del dueño">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6">
        <nav
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
          aria-label="Vistas por rol"
        >
          {VIEWS.map((v) => (
            <Link key={v.to} to={v.to} className="btn-secondary h-16">
              {v.label}
            </Link>
          ))}
        </nav>
        <DevicesSection />
        <section className="rounded-2xl bg-slate-900">
          <ComingSoon what="Ventas en tiempo real" stage={9} />
        </section>
      </div>
    </AppShell>
  );
}

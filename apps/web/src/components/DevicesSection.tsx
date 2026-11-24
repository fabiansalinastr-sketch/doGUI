import { type DeviceDto } from '@dogui/shared';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { apiFetch, ApiError } from '@/lib/api';

function formatWhen(iso: string | null): string {
  if (!iso) return 'nunca';
  return new Intl.DateTimeFormat('es-EC', {
    timeZone: 'America/Guayaquil',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(iso));
}

/**
 * Equipos vinculados del negocio: aquí el personal entra con su PIN (tablet de cocina, celular
 * de meseros o repartidores, computador de caja). Lo usan el panel del restaurante y
 * Administración (tiendas y restaurantes).
 */
export function DevicesSection() {
  const store = useAuth().me?.restaurant.businessType === 'TIENDA';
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
          {store
            ? 'Aún no hay dispositivos. Vincula el computador de caja y el celular de cada repartidor para que entren con su PIN.'
            : 'Aún no hay dispositivos. Vincula la tablet de cocina y el celular de los meseros para que entren con su PIN.'}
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

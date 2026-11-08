import { APP_NAME, ROLE_LABELS, type HealthResponse, type Role } from '@dogui/shared';
import { useEffect, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api';

type ApiState =
  { kind: 'cargando' } | { kind: 'ok'; data: HealthResponse } | { kind: 'error'; message: string };

const ROLES: Role[] = ['MESERO', 'COCINA', 'CAJERO', 'DUENO'];

export function InicioPage() {
  const [api, setApi] = useState<ApiState>({ kind: 'cargando' });

  useEffect(() => {
    let active = true;
    apiFetch<HealthResponse>('/health')
      .then((data) => active && setApi({ kind: 'ok', data }))
      .catch(
        (e: unknown) =>
          active &&
          setApi({
            kind: 'error',
            message: e instanceof ApiError ? e.message : 'No se pudo contactar la API.',
          }),
      );
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-8 px-4 py-10">
      <header className="flex items-center gap-4">
        <img src="/icon.svg" alt="" className="h-14 w-14" />
        <div>
          <h1 className="text-4xl font-black tracking-tight">{APP_NAME}</h1>
          <p className="text-slate-400">Gestión para restaurantes</p>
        </div>
      </header>

      <section aria-live="polite" className="rounded-2xl bg-slate-900 p-5">
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-400">
          Estado del servidor
        </h2>
        {api.kind === 'cargando' && <p className="text-lg">Conectando…</p>}
        {api.kind === 'ok' && (
          <p className="text-lg font-semibold text-emerald-400">
            ● Conectado (API v{api.data.version})
          </p>
        )}
        {api.kind === 'error' && (
          <p className="text-lg font-semibold text-red-400">● {api.message}</p>
        )}
      </section>

      <section className="grid grid-cols-2 gap-4">
        {ROLES.map((role) => (
          <button key={role} type="button" className="btn-secondary h-24 text-xl" disabled>
            {ROLE_LABELS[role]}
          </button>
        ))}
      </section>
      <p className="text-center text-sm text-slate-500">
        El inicio de sesión por rol se habilita en la etapa 3.
      </p>
    </main>
  );
}

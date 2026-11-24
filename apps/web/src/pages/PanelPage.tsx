import { Bike, ChefHat, NotebookPen, Settings2, Wallet } from 'lucide-react';
import { type DeviceDto } from '@dogui/shared';
import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { CashHistory } from './panel/CashHistory';
import { LiveSection } from './panel/LiveSection';
import { PeriodSection } from './panel/PeriodSection';
import { useAuth } from '@/auth/useAuth';
import { AppShell } from '@/components/AppShell';
import { apiFetch, ApiError } from '@/lib/api';

const VIEWS = [
  { to: '/admin/menu', label: 'Administrar', Icon: Settings2 },
  { to: '/mesero', label: 'Mesero', Icon: NotebookPen },
  { to: '/cocina', label: 'Cocina', Icon: ChefHat },
  { to: '/caja', label: 'Caja', Icon: Wallet },
  { to: '/delivery', label: 'Delivery', Icon: Bike },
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

const TABS = [
  { id: 'ventas', label: 'Ventas' },
  { id: 'caja', label: 'Cierres de caja' },
  { id: 'dispositivos', label: 'Dispositivos' },
] as const;
type TabId = (typeof TABS)[number]['id'];

export function PanelPage() {
  const { me } = useAuth();
  const [params, setParams] = useSearchParams();
  // El panel de restaurante no aplica a una tienda: su inicio es /tienda.
  if (me?.restaurant.businessType === 'TIENDA') return <Navigate to="/tienda" replace />;
  const tab: TabId = TABS.find((t) => t.id === params.get('vista'))?.id ?? 'ventas';
  return (
    <AppShell title="Panel del dueño">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5">
        <nav className="grid grid-cols-5 gap-2 sm:flex sm:flex-wrap" aria-label="Vistas por rol">
          {VIEWS.map(({ to, label, Icon }) => (
            <Link
              key={to}
              to={to}
              className="btn-secondary h-16 flex-col gap-1 px-1 text-[13px] tracking-tight sm:h-auto sm:flex-row sm:gap-2 sm:px-4 sm:text-base"
            >
              <Icon className="h-5 w-5 shrink-0 text-slate-300" aria-hidden />
              {label}
            </Link>
          ))}
        </nav>
        <div
          role="tablist"
          aria-label="Secciones del panel"
          className="flex gap-1 border-b border-slate-800"
        >
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={t.id === tab}
              onClick={() => setParams(t.id === 'ventas' ? {} : { vista: t.id }, { replace: true })}
              className={`-mb-px min-h-touch whitespace-nowrap border-b-2 px-3 text-base font-semibold transition-colors sm:px-4 ${
                t.id === tab
                  ? 'border-brand-500 text-slate-100'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {tab === 'ventas' && (
          <>
            <LiveSection />
            <PeriodSection />
          </>
        )}
        {tab === 'caja' && <CashHistory />}
        {tab === 'dispositivos' && <DevicesSection />}
      </div>
    </AppShell>
  );
}

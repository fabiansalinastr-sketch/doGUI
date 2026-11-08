import { type DishDto, formatCents } from '@dogui/shared';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppShell, ComingSoon } from '@/components/AppShell';
import { MenuBrowser } from '@/components/MenuBrowser';
import { ErrorText, Toggle } from '@/components/ui';
import { useAction } from '@/hooks/useApi';
import { useMenu } from '@/hooks/useMenu';
import { apiFetch } from '@/lib/api';

/** Consulta del menú (descripciones e ingredientes) para responder dudas del cliente. */
export function MenuPage() {
  const { menu, error } = useMenu();
  return (
    <AppShell title="Menú">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-4">
        <Link to="/mesero" className="btn-secondary self-start text-base">
          ← Mesas
        </Link>
        <ErrorText>{error}</ErrorText>
        {menu ? <MenuBrowser menu={menu} /> : <p className="text-slate-400">Cargando menú…</p>}
      </div>
    </AppShell>
  );
}

/** Cocina: marcar platos agotados / disponibles de su estación. */
function AvailabilityPanel() {
  const { menu, error, setMenu } = useMenu();
  const action = useAction();
  const [stationId, setStationId] = useState<string | null>(null);

  const dishes = useMemo(() => {
    if (!menu) return [];
    return (
      menu.categories
        .flatMap((c) => c.dishes)
        .filter((d) => !stationId || d.stationId === stationId)
        // Orden estable (alfabético): si un plato cambiara de lugar al agotarlo, el siguiente toque
        // podría caer sobre otro plato.
        .sort((a, b) => a.name.localeCompare(b.name, 'es'))
    );
  }, [menu, stationId]);

  async function toggle(d: DishDto, available: boolean) {
    const updated = await action.run(() =>
      apiFetch<DishDto>(`/dishes/${d.id}/availability`, { method: 'PATCH', body: { available } }),
    );
    if (updated) {
      setMenu(
        (m) =>
          m && {
            ...m,
            categories: m.categories.map((c) => ({
              ...c,
              dishes: c.dishes.map((x) => (x.id === updated.id ? updated : x)),
            })),
          },
      );
    }
  }

  if (!menu) return <p className="p-4 text-slate-400">{error ?? 'Cargando…'}</p>;
  const outCount = dishes.filter((d) => !d.available).length;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-4 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setStationId(null)}
          className={stationId === null ? 'btn-primary' : 'btn-secondary'}
        >
          Todas
        </button>
        {menu.stations.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setStationId(s.id)}
            className={stationId === s.id ? 'btn-primary' : 'btn-secondary'}
          >
            {s.name}
          </button>
        ))}
        <p className="ml-auto text-lg text-slate-400">
          {outCount === 0 ? 'Todo disponible' : `${outCount} agotado(s)`}
        </p>
      </div>
      <ErrorText>{action.error ?? error}</ErrorText>
      <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {dishes.map((d) => (
          <li
            key={d.id}
            className={`flex items-center gap-3 rounded-2xl p-4 ${d.available ? 'bg-slate-900' : 'bg-red-950/60 ring-1 ring-red-800'}`}
          >
            <div className="min-w-0 flex-1">
              <p className="text-xl font-bold">{d.name}</p>
              <p className="text-slate-400">{formatCents(d.priceCents)}</p>
            </div>
            <Toggle
              checked={d.available}
              onChange={(v) => void toggle(d, v)}
              disabled={action.busy}
              label={`Disponibilidad de ${d.name}`}
              onLabel="Disponible"
              offLabel="Agotado"
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function CocinaPage() {
  return (
    <AppShell title="Cocina · Disponibilidad">
      <AvailabilityPanel />
      <p className="px-4 pb-6 text-center text-slate-500">
        La pantalla de pedidos por estación llega en la etapa 6.
      </p>
    </AppShell>
  );
}

export function CajaPage() {
  return (
    <AppShell title="Caja">
      <ComingSoon what="Cobros, apertura y cierre de caja" stage={8} />
    </AppShell>
  );
}

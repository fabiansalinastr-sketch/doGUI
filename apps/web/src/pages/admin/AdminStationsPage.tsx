import { plural, type StationDto } from '@dogui/shared';
import { type FormEvent, useState } from 'react';
import { ErrorText, Field, Modal, MoveButtons, TextInput, Toggle } from '@/components/ui';
import { useAction, useApiGet } from '@/hooks/useApi';
import { moveItem } from '@/lib/text';
import { apiFetch } from '@/lib/api';

export function AdminStationsPage() {
  const stations = useApiGet<StationDto[]>('/stations');
  const action = useAction();
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<StationDto | null>(null);
  const [renameValue, setRenameValue] = useState('');

  async function add(e: FormEvent) {
    e.preventDefault();
    if (await action.run(() => apiFetch('/stations', { method: 'POST', body: { name } }))) {
      setName('');
      await stations.reload();
    }
  }

  async function patch(s: StationDto, body: object) {
    if (await action.run(() => apiFetch(`/stations/${s.id}`, { method: 'PATCH', body }))) {
      setRenaming(null);
      await stations.reload();
    }
  }

  async function move(from: number, to: number) {
    const ids = moveItem(stations.data ?? [], from, to).map((s) => s.id);
    const r = await action.run(() =>
      apiFetch<StationDto[]>('/stations/reorder', { method: 'POST', body: { ids } }),
    );
    if (r) stations.setData(r);
  }

  if (!stations.data) return <p className="text-slate-400">{stations.error ?? 'Cargando…'}</p>;

  return (
    <section className="flex flex-col gap-4">
      <div>
        <h2 className="text-2xl font-bold">Estaciones</h2>
        <p className="text-slate-400">
          Cada plato se prepara en una estación. Al enviar un pedido, cada estación recibe solo sus
          platos en su pantalla.
        </p>
      </div>
      <ErrorText>{action.error}</ErrorText>
      <ul className="flex flex-col gap-2">
        {stations.data.map((s, i) => (
          <li key={s.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-slate-900 p-3">
            <MoveButtons
              index={i}
              total={stations.data!.length}
              onMove={move}
              disabled={action.busy}
            />
            <div className="min-w-0 flex-1">
              <p className={`text-lg font-bold ${s.active ? '' : 'text-slate-500'}`}>{s.name}</p>
              <p className="text-sm text-slate-400">{plural(s.dishCount, 'plato', 'platos')}</p>
            </div>
            <button
              type="button"
              className="btn-secondary text-base"
              onClick={() => {
                setRenaming(s);
                setRenameValue(s.name);
              }}
            >
              Renombrar
            </button>
            <Toggle
              checked={s.active}
              onChange={(v) => void patch(s, { active: v })}
              label={`Estación ${s.name} activa`}
              onLabel="Activa"
              offLabel="Inactiva"
              disabled={action.busy}
            />
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex gap-2">
        <TextInput
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nueva estación (ej.: Bar)"
          aria-label="Nombre de la nueva estación"
        />
        <button
          type="submit"
          className="btn-primary"
          disabled={name.trim().length < 2 || action.busy}
        >
          Agregar
        </button>
      </form>

      <Modal open={renaming !== null} title="Renombrar estación" onClose={() => setRenaming(null)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (renaming) void patch(renaming, { name: renameValue });
          }}
          className="flex flex-col gap-4"
        >
          <Field label="Nombre">
            {(id) => (
              <TextInput
                id={id}
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
              />
            )}
          </Field>
          <ErrorText>{action.error}</ErrorText>
          <button type="submit" className="btn-primary" disabled={action.busy}>
            Guardar
          </button>
        </form>
      </Modal>
    </section>
  );
}

import { type TableDto } from '@dogui/shared';
import { QrCode } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { ErrorText, Field, Modal, MoveButtons, TextInput, Toggle } from '@/components/ui';
import { useAction, useApiGet } from '@/hooks/useApi';
import { moveItem } from '@/lib/text';
import { apiFetch } from '@/lib/api';

interface Form {
  name: string;
  capacity: string;
}

export function AdminTablesPage() {
  const tables = useApiGet<TableDto[]>('/tables');
  const action = useAction();
  const [editing, setEditing] = useState<TableDto | 'nueva' | null>(null);
  const [form, setForm] = useState<Form>({ name: '', capacity: '4' });

  function open(t: TableDto | 'nueva') {
    action.setError(null);
    setEditing(t);
    setForm(
      t === 'nueva'
        ? { name: `Mesa ${(tables.data?.length ?? 0) + 1}`, capacity: '4' }
        : { name: t.name, capacity: String(t.capacity) },
    );
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const body = { name: form.name, capacity: Number(form.capacity) };
    const ok = await action.run(() =>
      editing === 'nueva'
        ? apiFetch('/tables', { method: 'POST', body })
        : apiFetch(`/tables/${(editing as TableDto).id}`, { method: 'PATCH', body }),
    );
    if (ok) {
      setEditing(null);
      await tables.reload();
    }
  }

  async function setActive(t: TableDto, active: boolean) {
    if (
      await action.run(() => apiFetch(`/tables/${t.id}`, { method: 'PATCH', body: { active } }))
    ) {
      await tables.reload();
    }
  }

  async function move(from: number, to: number) {
    const ids = moveItem(tables.data ?? [], from, to).map((t) => t.id);
    const r = await action.run(() =>
      apiFetch<TableDto[]>('/tables/reorder', { method: 'POST', body: { ids } }),
    );
    if (r) tables.setData(r);
  }

  if (!tables.data) return <p className="text-slate-400">{tables.error ?? 'Cargando…'}</p>;

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <h2 className="text-2xl font-bold">Mesas</h2>
          <p className="text-slate-400">{tables.data.filter((t) => t.active).length} activas</p>
        </div>
        <Link to="/admin/carteles-qr" className="btn-secondary">
          <QrCode className="h-5 w-5" aria-hidden /> Carteles QR
        </Link>
        <button type="button" className="btn-primary" onClick={() => open('nueva')}>
          + Nueva mesa
        </button>
      </div>
      <ErrorText>{action.error}</ErrorText>
      <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
        {tables.data.map((t, i) => (
          <li key={t.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-slate-900 p-3">
            <MoveButtons
              index={i}
              total={tables.data!.length}
              onMove={move}
              disabled={action.busy}
            />
            <div className="min-w-0 flex-1">
              <p className={`text-lg font-bold ${t.active ? '' : 'text-slate-500'}`}>{t.name}</p>
              <p className="text-sm text-slate-400">{t.capacity} personas</p>
            </div>
            <button type="button" className="btn-secondary text-base" onClick={() => open(t)}>
              Editar
            </button>
            <Toggle
              checked={t.active}
              onChange={(v) => void setActive(t, v)}
              label={`${t.name} activa`}
              onLabel="Activa"
              offLabel="Inactiva"
              disabled={action.busy}
            />
          </li>
        ))}
      </ul>

      <Modal
        open={editing !== null}
        title={editing === 'nueva' ? 'Nueva mesa' : 'Editar mesa'}
        onClose={() => setEditing(null)}
      >
        <form onSubmit={save} className="flex flex-col gap-4">
          <Field label="Nombre o número">
            {(id) => (
              <TextInput
                id={id}
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            )}
          </Field>
          <Field label="Capacidad (personas)">
            {(id) => (
              <TextInput
                id={id}
                type="number"
                min={1}
                max={50}
                inputMode="numeric"
                required
                value={form.capacity}
                onChange={(e) => setForm({ ...form, capacity: e.target.value })}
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

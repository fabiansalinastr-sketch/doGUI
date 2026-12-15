import { Trash2 } from 'lucide-react';
import { type DeleteResult, type Role, ROLE_LABELS, type UserDto } from '@dogui/shared';
import { type FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { ErrorText, Field, Modal, Select, TextInput, Toggle } from '@/components/ui';
import { useAction, useApiGet } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';

interface Form {
  name: string;
  role: Role;
  pin: string;
  email: string;
  password: string;
}

const ROLE_ORDER: Role[] = [
  'MESERO',
  'COCINA',
  'CAJERO',
  'VENDEDOR',
  'SUPERVISOR',
  'REPARTIDOR',
  'DUENO',
];
/** Roles que tienen sentido en una tienda (sin mesas ni cocina). */
const STORE_ROLES: Role[] = ['CAJERO', 'VENDEDOR', 'REPARTIDOR', 'DUENO'];
const RESTAURANT_ROLES: Role[] = [
  'MESERO',
  'COCINA',
  'CAJERO',
  'SUPERVISOR',
  'REPARTIDOR',
  'DUENO',
];

const ROLE_COLORS: Record<Role, string> = {
  DUENO: 'bg-brand-600/20 text-brand-100',
  MESERO: 'bg-sky-600/20 text-sky-200',
  COCINA: 'bg-amber-600/20 text-amber-200',
  CAJERO: 'bg-emerald-600/20 text-emerald-200',
  SUPERVISOR: 'bg-violet-600/20 text-violet-200',
  REPARTIDOR: 'bg-rose-600/20 text-rose-200',
  VENDEDOR: 'bg-violet-600/20 text-violet-200',
};

export function AdminUsersPage() {
  const { me } = useAuth();
  const store = me?.restaurant.businessType === 'TIENDA';
  const roles = ROLE_ORDER.filter((r) => (store ? STORE_ROLES : RESTAURANT_ROLES).includes(r));
  const users = useApiGet<UserDto[]>('/users');
  const action = useAction();
  const [editing, setEditing] = useState<UserDto | 'nuevo' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState<Form>({
    name: '',
    role: 'MESERO',
    pin: '',
    email: '',
    password: '',
  });

  function open(u: UserDto | 'nuevo') {
    action.setError(null);
    setEditing(u);
    setForm(
      u === 'nuevo'
        ? { name: '', role: store ? 'CAJERO' : 'MESERO', pin: '', email: '', password: '' }
        : { name: u.name, role: u.role, pin: '', email: u.email ?? '', password: '' },
    );
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const isOwner = form.role === 'DUENO';
    const body: Record<string, unknown> = { name: form.name, role: form.role };
    if (form.pin) body.pin = form.pin;
    if (isOwner && form.email) body.email = form.email;
    if (isOwner && form.password) body.password = form.password;
    const ok = await action.run(() =>
      editing === 'nuevo'
        ? apiFetch('/users', { method: 'POST', body })
        : apiFetch(`/users/${(editing as UserDto).id}`, { method: 'PATCH', body }),
    );
    if (ok) {
      setEditing(null);
      await users.reload();
    }
  }

  async function setActive(u: UserDto, active: boolean) {
    if (await action.run(() => apiFetch(`/users/${u.id}`, { method: 'PATCH', body: { active } }))) {
      await users.reload();
    }
  }

  async function remove(u: UserDto) {
    if (
      !window.confirm(
        `¿Eliminar a ${u.name}?\n\nSi nunca trabajó (sin pedidos ni cobros), se borra por completo. Si tiene historial, se desactiva, se le quita el PIN y queda en «Eliminados» (el historial se conserva).`,
      )
    )
      return;
    const r = await action.run(() =>
      apiFetch<DeleteResult>(`/users/${u.id}`, { method: 'DELETE' }),
    );
    if (r) {
      setNotice(
        r.result === 'BORRADO'
          ? `${u.name} se borró por completo.`
          : `${u.name} tiene historial: quedó oculto en «Eliminados».`,
      );
      await users.reload();
    }
  }

  async function restore(u: UserDto) {
    if (await action.run(() => apiFetch(`/users/${u.id}/restore`, { method: 'POST' }))) {
      setNotice(`${u.name} volvió como inactivo. Asígnale un PIN y actívalo para que entre.`);
      await users.reload();
    }
  }

  if (!users.data) return <p className="text-slate-400">{users.error ?? 'Cargando…'}</p>;
  const isNew = editing === 'nuevo';
  const visible = users.data.filter((u) => !u.deletedAt);
  const deleted = users.data.filter((u) => u.deletedAt);

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <h2 className="text-2xl font-bold">Usuarios</h2>
          <p className="text-slate-400">
            {store
              ? 'Caja, vendedores y repartidores entran con un PIN de 4 dígitos en un dispositivo vinculado. El vendedor arma la venta y la manda a caja; el repartidor ve solo sus entregas.'
              : 'Meseros, cocina, caja, supervisor y repartidores entran con un PIN de 4 dígitos en un dispositivo vinculado. El supervisor ve y maneja mesas y cocina, sin caja ni administración. El repartidor solo ve sus entregas.'}
          </p>
        </div>
        <Link to="/admin/dispositivos" className="btn-secondary">
          Vincular dispositivos
        </Link>
        <button type="button" className="btn-primary" onClick={() => open('nuevo')}>
          + Nuevo usuario
        </button>
      </div>
      <ErrorText>{editing === null ? action.error : null}</ErrorText>
      {notice && (
        <p
          role="status"
          className="rounded-xl bg-emerald-500/15 px-4 py-2 font-semibold text-emerald-200"
        >
          {notice}
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {visible.map((u) => (
          <li
            key={u.id}
            className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-slate-900 p-3"
          >
            <div className="min-w-0 flex-1 basis-48">
              <p className={`text-lg font-bold ${u.active ? '' : 'text-slate-500 line-through'}`}>
                {u.name}
                {u.id === me?.user.id && <span className="ml-2 text-sm text-slate-400">(tú)</span>}
              </p>
              <p className="flex flex-wrap items-center gap-2 text-sm text-slate-400">
                <span className={`rounded-full px-2 py-0.5 font-semibold ${ROLE_COLORS[u.role]}`}>
                  {ROLE_LABELS[u.role]}
                </span>
                <span className="min-w-0 break-all">
                  {u.email ?? (u.hasPin ? 'Con PIN' : 'Sin PIN')}
                </span>
              </p>
            </div>
            <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
              <button type="button" className="btn-secondary text-base" onClick={() => open(u)}>
                Editar
              </button>
              <Toggle
                checked={u.active}
                onChange={(v) => void setActive(u, v)}
                label={`${u.name} activo`}
                onLabel="Activo"
                offLabel="Inactivo"
                disabled={action.busy || u.id === me?.user.id}
              />
              {u.id !== me?.user.id && (
                <button
                  type="button"
                  className="btn-secondary px-3 text-red-300"
                  onClick={() => void remove(u)}
                  aria-label={`Eliminar a ${u.name}`}
                  title="Eliminar"
                >
                  <Trash2 className="h-5 w-5" aria-hidden />
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>

      {deleted.length > 0 && (
        <details className="rounded-2xl bg-slate-900/60 p-4">
          <summary className="cursor-pointer font-semibold text-slate-300">
            Eliminados ({deleted.length})
          </summary>
          <p className="mt-2 text-sm text-slate-400">
            Tienen pedidos o cobros en el historial, por eso no se borran del todo.
          </p>
          <ul className="mt-3 flex flex-col gap-2">
            {deleted.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center gap-3">
                <span className="min-w-0 flex-1 text-slate-400">
                  {u.name} · {ROLE_LABELS[u.role]}
                </span>
                <button
                  type="button"
                  className="btn-secondary text-base"
                  onClick={() => void restore(u)}
                >
                  Recuperar
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}

      <Modal
        open={editing !== null}
        title={isNew ? 'Nuevo usuario' : 'Editar usuario'}
        onClose={() => setEditing(null)}
      >
        <form onSubmit={save} className="flex flex-col gap-4">
          <Field label="Nombre">
            {(id) => (
              <TextInput
                id={id}
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            )}
          </Field>
          <Field label="Rol">
            {(id) => (
              <Select
                id={id}
                value={form.role}
                disabled={!isNew && (editing as UserDto).id === me?.user.id}
                onChange={(e) => setForm({ ...form, role: e.target.value as Role })}
              >
                {(roles.includes(form.role) ? roles : [...roles, form.role]).map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            label={isNew ? 'PIN (4 dígitos)' : 'Nuevo PIN (opcional)'}
            hint={
              isNew
                ? undefined
                : 'Déjalo vacío para mantener el actual. Cambiarlo cierra sus sesiones.'
            }
          >
            {(id) => (
              <TextInput
                id={id}
                inputMode="numeric"
                autoComplete="off"
                pattern="\d{4}"
                maxLength={4}
                required={isNew && form.role !== 'DUENO'}
                value={form.pin}
                onChange={(e) => setForm({ ...form, pin: e.target.value.replace(/\D/g, '') })}
              />
            )}
          </Field>
          {form.role === 'DUENO' && (
            <>
              <Field label="Correo">
                {(id) => (
                  <TextInput
                    id={id}
                    type="email"
                    required
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                  />
                )}
              </Field>
              <Field
                label={isNew ? 'Contraseña' : 'Nueva contraseña (opcional)'}
                hint={
                  isNew
                    ? 'Mínimo 8 caracteres. Si el correo ya tiene cuenta en doGui, este local se agrega a esa cuenta y su contraseña no cambia.'
                    : 'Mínimo 8 caracteres. Es la de su cuenta: vale en todos sus locales.'
                }
              >
                {(id) => (
                  <TextInput
                    id={id}
                    type="password"
                    autoComplete="new-password"
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                  />
                )}
              </Field>
            </>
          )}
          <ErrorText>{action.error}</ErrorText>
          <button type="submit" className="btn-primary" disabled={action.busy}>
            Guardar
          </button>
        </form>
      </Modal>
    </section>
  );
}

import { type Role, ROLE_LABELS, type UserDto } from '@dogui/shared';
import { type FormEvent, useState } from 'react';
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

const ROLE_ORDER: Role[] = ['MESERO', 'COCINA', 'CAJERO', 'DUENO'];

const ROLE_COLORS: Record<Role, string> = {
  DUENO: 'bg-brand-600/20 text-brand-100',
  MESERO: 'bg-sky-600/20 text-sky-200',
  COCINA: 'bg-amber-600/20 text-amber-200',
  CAJERO: 'bg-emerald-600/20 text-emerald-200',
};

export function AdminUsersPage() {
  const { me } = useAuth();
  const users = useApiGet<UserDto[]>('/users');
  const action = useAction();
  const [editing, setEditing] = useState<UserDto | 'nuevo' | null>(null);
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
        ? { name: '', role: 'MESERO', pin: '', email: '', password: '' }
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

  if (!users.data) return <p className="text-slate-400">{users.error ?? 'Cargando…'}</p>;
  const isNew = editing === 'nuevo';

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <h2 className="text-2xl font-bold">Usuarios</h2>
          <p className="text-slate-400">
            Meseros, cocina y caja entran con un PIN de 4 dígitos en un dispositivo vinculado.
          </p>
        </div>
        <button type="button" className="btn-primary" onClick={() => open('nuevo')}>
          + Nuevo usuario
        </button>
      </div>
      <ErrorText>{editing === null ? action.error : null}</ErrorText>
      <ul className="flex flex-col gap-2">
        {users.data.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-slate-900 p-3">
            <div className="min-w-0 flex-1">
              <p className={`text-lg font-bold ${u.active ? '' : 'text-slate-500 line-through'}`}>
                {u.name}
                {u.id === me?.user.id && <span className="ml-2 text-sm text-slate-400">(tú)</span>}
              </p>
              <p className="flex flex-wrap items-center gap-2 text-sm text-slate-400">
                <span className={`rounded-full px-2 py-0.5 font-semibold ${ROLE_COLORS[u.role]}`}>
                  {ROLE_LABELS[u.role]}
                </span>
                {u.email ?? (u.hasPin ? 'Con PIN' : 'Sin PIN')}
              </p>
            </div>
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
          </li>
        ))}
      </ul>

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
                {ROLE_ORDER.map((r) => (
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
                hint="Mínimo 8 caracteres."
              >
                {(id) => (
                  <TextInput
                    id={id}
                    type="password"
                    autoComplete="new-password"
                    required={isNew}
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

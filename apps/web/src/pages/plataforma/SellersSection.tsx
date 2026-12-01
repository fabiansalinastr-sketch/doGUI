import { formatCents, type SellerDto, type SellerRequest } from '@dogui/shared';
import { Check, Copy, Pencil, Plus, UserCheck, UserX } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { ErrorText, Field, Modal, TextInput } from '@/components/ui';
import { useAction } from '@/hooks/useApi';
import { platformFetch } from './platformApi';

const EMPTY: Required<SellerRequest> = { name: '', phone: '', email: '', idNumber: '', note: '' };

/**
 * Vendedores de doGui: su código (el que dan a sus clientes), cuántos negocios tienen a su nombre,
 * cuántos pagan y cuánto suman al mes. Los vendedores no se borran: se desactivan.
 */
export function SellersSection({
  sellers,
  onChanged,
}: {
  sellers: SellerDto[];
  onChanged(): Promise<void>;
}) {
  const [editing, setEditing] = useState<SellerDto | 'new' | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const action = useAction();

  async function toggle(s: SellerDto) {
    if (
      s.active &&
      !window.confirm(
        `¿Desactivar a ${s.name}? Ya no se le podrán asignar negocios nuevos; los que vendió siguen a su nombre.`,
      )
    ) {
      return;
    }
    const ok = await action.run(() =>
      platformFetch<SellerDto>(`/vendedores/${s.id}`, {
        method: 'PATCH',
        body: { active: !s.active },
      }),
    );
    if (ok) await onChanged();
  }

  function copy(code: string) {
    void navigator.clipboard?.writeText(code).then(
      () => setCopied(code),
      () => undefined,
    );
  }

  return (
    <section className="flex flex-col gap-3" aria-labelledby="sellers-title">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="sellers-title" className="mr-auto text-xl font-bold">
          Vendedores
        </h2>
        <button type="button" className="btn-primary" onClick={() => setEditing('new')}>
          <Plus className="h-5 w-5" aria-hidden />
          Nuevo vendedor
        </button>
      </div>
      <p className="text-sm text-slate-400">
        Cada vendedor tiene un código. Al crear un negocio, elige quién lo vendió: queda a su nombre
        para su comisión.
      </p>
      <ErrorText>{action.error}</ErrorText>
      {sellers.length === 0 ? (
        <p className="rounded-2xl bg-slate-900 p-5 text-slate-400">
          Aún no hay vendedores. Créalos con «Nuevo vendedor».
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {sellers.map((s) => (
            <li
              key={s.id}
              className={`flex flex-wrap items-start gap-4 rounded-2xl bg-slate-900 p-4 ${
                s.active ? '' : 'opacity-60'
              }`}
            >
              <div className="min-w-[12rem] flex-1">
                <p className="text-lg font-bold">
                  {s.name}
                  {!s.active && (
                    <span className="ml-2 rounded-full bg-slate-800 px-2 py-0.5 align-middle text-sm font-semibold text-slate-400">
                      Inactivo
                    </span>
                  )}
                </p>
                <p className="text-sm text-slate-400">
                  {[s.phone, s.email, s.idNumber && `C.I./RUC ${s.idNumber}`]
                    .filter(Boolean)
                    .join(' · ') || 'Sin datos de contacto'}
                </p>
                {s.note && <p className="text-sm text-slate-400">{s.note}</p>}
              </div>
              <button
                type="button"
                onClick={() => copy(s.code)}
                className="flex items-center gap-2 rounded-xl bg-slate-950 px-3 py-2 font-mono text-lg font-bold tracking-widest ring-1 ring-slate-700 hover:ring-brand-500"
                aria-label={`Copiar el código ${s.code}`}
                title="Copiar código"
              >
                {s.code}
                {copied === s.code ? (
                  <Check className="h-4 w-4 text-[var(--viz-good)]" aria-hidden />
                ) : (
                  <Copy className="h-4 w-4 text-slate-400" aria-hidden />
                )}
              </button>
              <dl className="grid grid-cols-4 gap-x-4 gap-y-0.5 text-center text-sm">
                <dt className="text-slate-400">Negocios</dt>
                <dt className="text-slate-400">En prueba</dt>
                <dt className="text-slate-400">Pagando</dt>
                <dt className="text-slate-400">Al mes</dt>
                <dd className="text-lg font-bold tabular-nums">{s.stats.businesses}</dd>
                <dd className="text-lg font-bold tabular-nums">{s.stats.trial}</dd>
                <dd className="text-lg font-bold tabular-nums">{s.stats.paying}</dd>
                <dd className="text-lg font-bold tabular-nums">{formatCents(s.stats.mrrCents)}</dd>
              </dl>
              <div className="flex w-full justify-end gap-2">
                <button
                  type="button"
                  className="btn-secondary px-4 text-base"
                  onClick={() => setEditing(s)}
                >
                  <Pencil className="h-5 w-5" aria-hidden />
                  Editar
                </button>
                <button
                  type="button"
                  className={`btn px-4 text-base ${
                    s.active ? 'text-red-300 hover:bg-red-950' : 'btn-secondary'
                  }`}
                  disabled={action.busy}
                  onClick={() => void toggle(s)}
                >
                  {s.active ? (
                    <UserX className="h-5 w-5" aria-hidden />
                  ) : (
                    <UserCheck className="h-5 w-5" aria-hidden />
                  )}
                  {s.active ? 'Desactivar' : 'Activar'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <SellerModal
        seller={editing}
        onClose={() => setEditing(null)}
        onSaved={async () => {
          setEditing(null);
          await onChanged();
        }}
      />
    </section>
  );
}

function SellerModal({
  seller,
  onClose,
  onSaved,
}: {
  seller: SellerDto | 'new' | null;
  onClose(): void;
  onSaved(): Promise<void>;
}) {
  const [form, setForm] = useState(EMPTY);
  const action = useAction();
  const isNew = seller === 'new';

  useEffect(() => {
    action.setError(null);
    setForm(
      seller && seller !== 'new'
        ? {
            name: seller.name,
            phone: seller.phone ?? '',
            email: seller.email ?? '',
            idNumber: seller.idNumber ?? '',
            note: seller.note ?? '',
          }
        : EMPTY,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seller]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const body = {
      name: form.name.trim(),
      phone: form.phone.trim(),
      email: form.email.trim(),
      idNumber: form.idNumber.trim(),
      note: form.note.trim(),
    };
    const ok = await action.run(() =>
      isNew
        ? platformFetch<SellerDto>('/vendedores', { method: 'POST', body })
        : platformFetch<SellerDto>(`/vendedores/${(seller as SellerDto).id}`, {
            method: 'PATCH',
            body,
          }),
    );
    if (ok) await onSaved();
  }

  const set = (k: keyof SellerRequest) => (v: string) => setForm({ ...form, [k]: v });

  return (
    <Modal
      open={seller !== null}
      title={isNew ? 'Nuevo vendedor' : `Editar a ${form.name || 'vendedor'}`}
      onClose={onClose}
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label="Nombre">
          {(id) => (
            <TextInput id={id} value={form.name} onChange={(e) => set('name')(e.target.value)} />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Celular (opcional)">
            {(id) => (
              <TextInput
                id={id}
                inputMode="tel"
                value={form.phone}
                onChange={(e) => set('phone')(e.target.value)}
              />
            )}
          </Field>
          <Field label="Cédula o RUC (opcional)" hint="Para su contrato y sus facturas.">
            {(id) => (
              <TextInput
                id={id}
                inputMode="numeric"
                value={form.idNumber}
                onChange={(e) => set('idNumber')(e.target.value)}
              />
            )}
          </Field>
        </div>
        <Field label="Correo (opcional)">
          {(id) => (
            <TextInput
              id={id}
              type="email"
              inputMode="email"
              value={form.email}
              onChange={(e) => set('email')(e.target.value)}
            />
          )}
        </Field>
        <Field label="Nota (opcional)" hint="Ej.: zona donde vende.">
          {(id) => (
            <TextInput
              id={id}
              value={form.note}
              maxLength={200}
              onChange={(e) => set('note')(e.target.value)}
            />
          )}
        </Field>
        {isNew && (
          <p className="text-sm text-slate-400">
            El código se genera solo con las primeras letras del nombre (p. ej. ANA7K2).
          </p>
        )}
        <ErrorText>{action.error}</ErrorText>
        <div className="flex gap-3">
          <button type="button" className="btn-secondary flex-1" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="submit"
            className="btn-primary flex-1"
            disabled={action.busy || form.name.trim().length < 2}
          >
            {isNew ? 'Crear vendedor' : 'Guardar'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

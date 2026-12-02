import { Check, Trash2 } from 'lucide-react';
import {
  type CategoryDto,
  type DeleteResult,
  DISH_IVA_RATES_BP,
  type DishDto,
  formatCents,
  formatRate,
  parseToCents,
  validateOptionGroups,
  type StationDto,
} from '@dogui/shared';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import {
  ErrorText,
  Field,
  Modal,
  MoveButtons,
  Select,
  TextArea,
  TextInput,
  Toggle,
} from '@/components/ui';
import { useAction, useApiGet } from '@/hooks/useApi';
import { moveItem } from '@/lib/text';
import { DishPhoto } from '@/components/DishPhoto';
import { OptionGroupsEditor } from '@/components/OptionGroupsEditor';
import { type EditableGroup, fromEditable, toEditable } from '@/lib/optionGroups';
import { PhotoPicker } from '@/components/PhotoPicker';
import { apiFetch } from '@/lib/api';

interface DishForm {
  name: string;
  description: string;
  ingredients: string;
  quickNotes: string;
  price: string;
  categoryId: string;
  stationId: string;
  extraStationIds: string[];
  /** "" = la general del restaurante; si no, puntos básicos. */
  iva: string;
  optionGroups: EditableGroup[];
  photoUrl: string;
  available: boolean;
}

const emptyForm = (categoryId: string, stationId: string): DishForm => ({
  name: '',
  description: '',
  ingredients: '',
  quickNotes: '',
  price: '',
  categoryId,
  stationId,
  extraStationIds: [],
  iva: '',
  optionGroups: [],
  photoUrl: '',
  available: true,
});

const toForm = (d: DishDto): DishForm => ({
  name: d.name,
  description: d.description,
  ingredients: d.ingredients.join(', '),
  quickNotes: d.quickNotes.join(', '),
  price: (d.priceCents / 100).toFixed(2).replace('.', ','),
  categoryId: d.categoryId,
  stationId: d.stationId,
  extraStationIds: d.extraStationIds,
  iva: d.ivaRateBp === null ? '' : String(d.ivaRateBp),
  optionGroups: toEditable(d.optionGroups ?? []),
  photoUrl: d.photoUrl ?? '',
  available: d.available,
});

export function AdminMenuPage() {
  const cats = useApiGet<CategoryDto[]>('/categories');
  const stations = useApiGet<StationDto[]>('/stations');
  const dishes = useApiGet<DishDto[]>('/dishes?archivados=true');
  const action = useAction();

  const [selected, setSelected] = useState<string | null>(null);
  const [newCategory, setNewCategory] = useState('');
  const [renaming, setRenaming] = useState<CategoryDto | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [editing, setEditing] = useState<DishDto | 'nuevo' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState<DishForm | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!selected && cats.data?.[0]) setSelected(cats.data[0].id);
  }, [cats.data, selected]);

  const activeStations = (stations.data ?? []).filter((s) => s.active);
  const stationName = (id: string) => stations.data?.find((s) => s.id === id)?.name ?? '—';

  const inCategory = useMemo(
    () =>
      (dishes.data ?? [])
        .filter((d) => d.categoryId === selected && !d.archivedAt)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [dishes.data, selected],
  );
  const archived = useMemo(
    () =>
      (dishes.data ?? []).filter((d) => d.categoryId === selected && d.archivedAt && !d.deletedAt),
    [dishes.data, selected],
  );
  const deleted = useMemo(
    () => (dishes.data ?? []).filter((d) => d.categoryId === selected && d.deletedAt),
    [dishes.data, selected],
  );

  const reloadAll = () => Promise.all([cats.reload(), dishes.reload()]);

  // ── Categorías ──
  async function addCategory(e: FormEvent) {
    e.preventDefault();
    const c = await action.run(() =>
      apiFetch<CategoryDto>('/categories', { method: 'POST', body: { name: newCategory } }),
    );
    if (c) {
      setNewCategory('');
      await cats.reload();
      setSelected(c.id);
    }
  }

  async function moveCategory(from: number, to: number) {
    const ids = moveItem(cats.data ?? [], from, to).map((c) => c.id);
    const r = await action.run(() =>
      apiFetch<CategoryDto[]>('/categories/reorder', { method: 'POST', body: { ids } }),
    );
    if (r) cats.setData(r);
  }

  async function patchCategory(c: CategoryDto, body: object) {
    if (await action.run(() => apiFetch(`/categories/${c.id}`, { method: 'PATCH', body }))) {
      setRenaming(null);
      await cats.reload();
    }
  }

  // ── Platos ──
  function openDish(d: DishDto | 'nuevo') {
    setEditing(d);
    setFormError(null);
    setForm(d === 'nuevo' ? emptyForm(selected ?? '', activeStations[0]?.id ?? '') : toForm(d));
  }

  async function saveDish(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    const priceCents = parseToCents(form.price);
    if (priceCents === null || priceCents < 0) {
      setFormError('Escribe el precio, por ejemplo 7,50.');
      return;
    }
    const optionGroups = fromEditable(form.optionGroups);
    const optionsProblem =
      typeof optionGroups === 'string' ? optionGroups : validateOptionGroups(optionGroups);
    if (optionsProblem) {
      setFormError(optionsProblem);
      return;
    }
    const body = {
      optionGroups,
      name: form.name,
      description: form.description,
      ingredients: form.ingredients
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      quickNotes: form.quickNotes
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      priceCents,
      categoryId: form.categoryId,
      stationId: form.stationId,
      extraStationIds: form.extraStationIds.filter((id) => id !== form.stationId),
      ivaRateBp: form.iva === '' ? null : Number(form.iva),
      photoUrl: form.photoUrl.trim() || null,
      available: form.available,
    };
    const path = editing === 'nuevo' ? '/dishes' : `/dishes/${(editing as DishDto).id}`;
    const ok = await action.run(() =>
      apiFetch(path, { method: editing === 'nuevo' ? 'POST' : 'PATCH', body }),
    );
    if (ok) {
      setEditing(null);
      await reloadAll();
    } else {
      setFormError(null);
    }
  }

  async function moveDish(from: number, to: number) {
    const ids = moveItem(inCategory, from, to).map((d) => d.id);
    if (await action.run(() => apiFetch('/dishes/reorder', { method: 'POST', body: { ids } }))) {
      await dishes.reload();
    }
  }

  async function setAvailable(d: DishDto, available: boolean) {
    if (
      await action.run(() =>
        apiFetch(`/dishes/${d.id}/availability`, { method: 'PATCH', body: { available } }),
      )
    ) {
      await dishes.reload();
    }
  }

  async function archive(d: DishDto) {
    if (!window.confirm(`¿Archivar «${d.name}»? Dejará de aparecer en el menú.`)) return;
    if (await action.run(() => apiFetch(`/dishes/${d.id}`, { method: 'DELETE' }))) {
      await reloadAll();
    }
  }

  async function remove(d: DishDto) {
    if (
      !window.confirm(
        `¿Eliminar «${d.name}»?\n\nSi nunca se vendió, se borra por completo. Si ya se vendió, queda oculto en «Eliminados» (las ventas pasadas no cambian).`,
      )
    )
      return;
    const r = await action.run(() =>
      apiFetch<DeleteResult>(`/dishes/${d.id}/delete`, { method: 'POST' }),
    );
    if (r) {
      setNotice(
        r.result === 'BORRADO'
          ? `«${d.name}» se borró por completo.`
          : `«${d.name}» ya se vendió: quedó oculto en «Eliminados».`,
      );
      if (editing && editing !== 'nuevo' && editing.id === d.id) setEditing(null);
      await reloadAll();
    }
  }

  async function undelete(d: DishDto) {
    if (await action.run(() => apiFetch(`/dishes/${d.id}/undelete`, { method: 'POST' }))) {
      setNotice(`«${d.name}» volvió a «Archivados»: restáuralo para que aparezca en el menú.`);
      await reloadAll();
    }
  }

  async function restore(d: DishDto) {
    if (await action.run(() => apiFetch(`/dishes/${d.id}/restore`, { method: 'POST' }))) {
      await reloadAll();
    }
  }

  const loadError = cats.error ?? stations.error ?? dishes.error;
  if (!cats.data || !dishes.data || !stations.data) {
    return <p className="text-slate-400">{loadError ?? 'Cargando…'}</p>;
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,300px)_minmax(0,1fr)]">
      {/* Categorías */}
      <section className="flex flex-col gap-3 rounded-2xl bg-slate-900 p-4">
        <h2 className="text-lg font-bold">Categorías</h2>
        <ul className="flex flex-col gap-2">
          {cats.data.map((c, i) => (
            <li key={c.id} className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setSelected(c.id)}
                className={`flex min-h-touch min-w-0 flex-1 items-center justify-between gap-2 rounded-xl px-3 text-left font-semibold ${
                  selected === c.id ? 'bg-slate-100 text-slate-950' : 'bg-slate-800'
                } ${c.active ? '' : 'opacity-50'}`}
              >
                <span className="truncate">{c.name}</span>
                <span className="shrink-0 rounded-full bg-black/20 px-2 text-sm opacity-90">
                  {c.dishCount}
                </span>
              </button>
              <MoveButtons
                index={i}
                total={cats.data!.length}
                onMove={moveCategory}
                disabled={action.busy}
              />
            </li>
          ))}
        </ul>
        <form onSubmit={addCategory} className="flex gap-2">
          <TextInput
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value)}
            placeholder="Nueva categoría"
            aria-label="Nombre de la nueva categoría"
          />
          <button type="submit" className="btn-primary" disabled={newCategory.trim().length < 2}>
            +
          </button>
        </form>
      </section>

      {/* Platos de la categoría */}
      <section className="flex min-w-0 flex-col gap-3">
        <ErrorText>{action.error}</ErrorText>
        {notice && (
          <p
            role="status"
            className="rounded-xl bg-emerald-500/15 px-4 py-2 font-semibold text-emerald-200"
          >
            {notice}
          </p>
        )}
        {selected && (
          <div className="flex flex-wrap items-center gap-2">
            {(() => {
              const c = cats.data.find((x) => x.id === selected)!;
              return (
                <>
                  <h2 className="mr-auto text-2xl font-bold">{c.name}</h2>
                  <button
                    type="button"
                    className="btn-secondary text-base"
                    onClick={() => {
                      setRenaming(c);
                      setRenameValue(c.name);
                    }}
                  >
                    Renombrar
                  </button>
                  <Toggle
                    checked={c.active}
                    onChange={(v) => void patchCategory(c, { active: v })}
                    label="Categoría visible en el menú"
                    onLabel="Visible"
                    offLabel="Oculta"
                    disabled={action.busy}
                  />
                  <button
                    type="button"
                    className="btn-primary text-base"
                    onClick={() => openDish('nuevo')}
                  >
                    + Nuevo plato
                  </button>
                </>
              );
            })()}
          </div>
        )}

        {inCategory.length === 0 && (
          <p className="rounded-2xl bg-slate-900 p-6 text-center text-slate-400">
            Esta categoría no tiene platos.
          </p>
        )}
        <ul className="flex flex-col gap-2">
          {inCategory.map((d, i) => (
            <li
              key={d.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-slate-900 p-3"
            >
              <MoveButtons
                index={i}
                total={inCategory.length}
                onMove={moveDish}
                disabled={action.busy}
              />
              <DishPhoto url={d.photoUrl} name={d.name} size="sm" />
              <div className="min-w-0 flex-1 basis-40">
                <p className="text-lg font-bold leading-tight">{d.name}</p>
                <p className="text-sm text-slate-400">
                  {formatCents(d.priceCents)} ·{' '}
                  {[d.stationId, ...d.extraStationIds].map(stationName).join(' + ')}
                </p>
              </div>
              <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                <Toggle
                  checked={d.available}
                  onChange={(v) => void setAvailable(d, v)}
                  label={`Disponibilidad de ${d.name}`}
                  onLabel="Disponible"
                  offLabel="Agotado"
                  disabled={action.busy}
                />
                <button
                  type="button"
                  className="btn-secondary text-base"
                  onClick={() => openDish(d)}
                >
                  Editar
                </button>
                <button
                  type="button"
                  className="btn-secondary text-base"
                  onClick={() => void archive(d)}
                  title="Quitar del menú sin borrar"
                >
                  Archivar
                </button>
                <button
                  type="button"
                  className="btn-secondary px-3 text-red-300"
                  onClick={() => void remove(d)}
                  aria-label={`Eliminar ${d.name}`}
                  title="Eliminar"
                >
                  <Trash2 className="h-5 w-5" aria-hidden />
                </button>
              </div>
            </li>
          ))}
        </ul>

        {archived.length > 0 && (
          <details className="rounded-2xl bg-slate-900/60 p-4">
            <summary className="cursor-pointer font-semibold text-slate-300">
              Archivados ({archived.length})
            </summary>
            <ul className="mt-3 flex flex-col gap-2">
              {archived.map((d) => (
                <li key={d.id} className="flex items-center gap-3">
                  <span className="flex-1 text-slate-400">{d.name}</span>
                  <button
                    type="button"
                    className="btn-secondary text-base"
                    onClick={() => void restore(d)}
                  >
                    Restaurar
                  </button>
                  <button
                    type="button"
                    className="btn-secondary px-3 text-red-300"
                    onClick={() => void remove(d)}
                    aria-label={`Eliminar ${d.name}`}
                  >
                    <Trash2 className="h-5 w-5" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
        {deleted.length > 0 && (
          <details className="rounded-2xl bg-slate-900/40 p-4">
            <summary className="cursor-pointer font-semibold text-slate-400">
              Eliminados ({deleted.length})
            </summary>
            <p className="mt-2 text-sm text-slate-500">
              Ya se vendieron: se ocultan para no alterar las ventas pasadas.
            </p>
            <ul className="mt-3 flex flex-col gap-2">
              {deleted.map((d) => (
                <li key={d.id} className="flex items-center gap-3">
                  <span className="min-w-0 flex-1 truncate text-slate-500">{d.name}</span>
                  <button
                    type="button"
                    className="btn-secondary text-base"
                    onClick={() => void undelete(d)}
                  >
                    Recuperar
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      {/* Renombrar categoría */}
      <Modal open={renaming !== null} title="Renombrar categoría" onClose={() => setRenaming(null)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (renaming) void patchCategory(renaming, { name: renameValue });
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

      {/* Crear / editar plato */}
      <Modal
        open={editing !== null && form !== null}
        title={editing === 'nuevo' ? 'Nuevo plato' : 'Editar plato'}
        onClose={() => setEditing(null)}
      >
        {form && (
          <form onSubmit={saveDish} className="flex flex-col gap-4">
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
            <Field label="Descripción">
              {(id) => (
                <TextArea
                  id={id}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                />
              )}
            </Field>
            <Field label="Ingredientes" hint="Sepáralos con comas.">
              {(id) => (
                <TextInput
                  id={id}
                  value={form.ingredients}
                  onChange={(e) => setForm({ ...form, ingredients: e.target.value })}
                />
              )}
            </Field>
            {/* Opcional y plegado: con las opciones del plato (guarnición, término, extras) casi no
                hace falta. Se abre solo si el plato ya tiene notas rápidas. */}
            <details
              key={editing === 'nuevo' ? 'nuevo' : (editing?.id ?? '')}
              // Abierta al empezar solo si ya hay notas; después la abre o cierra quien edita.
              ref={(el) => {
                if (el && !el.dataset.init) {
                  el.open = form.quickNotes.trim() !== '';
                  el.dataset.init = '1';
                }
              }}
              className="group rounded-xl bg-slate-800/40 px-3 py-2 ring-1 ring-slate-700"
            >
              <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-2 font-semibold">
                <span>
                  Notas rápidas para el mesero{' '}
                  <span className="font-normal text-slate-400">(opcional)</span>
                </span>
                <span
                  aria-hidden
                  className="text-slate-400 transition-transform group-open:rotate-180"
                >
                  ▾
                </span>
              </summary>
              <div className="pb-2 pt-1">
                <Field
                  label="Notas rápidas"
                  hint="Botones para el mesero al anotar. Sepáralas con comas. Ej.: Sin cebolla, Para compartir"
                >
                  {(id) => (
                    <TextInput
                      id={id}
                      value={form.quickNotes}
                      onChange={(e) => setForm({ ...form, quickNotes: e.target.value })}
                    />
                  )}
                </Field>
              </div>
            </details>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Precio (USD)" hint="Ej.: 7,50">
                {(id) => (
                  <TextInput
                    id={id}
                    inputMode="decimal"
                    required
                    value={form.price}
                    onChange={(e) => setForm({ ...form, price: e.target.value })}
                  />
                )}
              </Field>
              <Field label="Estación que lo prepara">
                {(id) => (
                  <Select
                    id={id}
                    value={form.stationId}
                    onChange={(e) => setForm({ ...form, stationId: e.target.value })}
                  >
                    {activeStations.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
            {activeStations.length > 1 && (
              <fieldset className="flex flex-col gap-2">
                <legend className="font-semibold">También se prepara en</legend>
                <p className="text-sm text-slate-400">
                  Para platos con partes en otra estación (ej.: la carne en Parrilla). Cada estación
                  lo ve en su pantalla y el mesero recibe el aviso cuando todas terminan.
                </p>
                <div className="flex flex-wrap gap-2">
                  {activeStations
                    .filter((st) => st.id !== form.stationId)
                    .map((st) => {
                      const on = form.extraStationIds.includes(st.id);
                      return (
                        <button
                          key={st.id}
                          type="button"
                          aria-pressed={on}
                          onClick={() =>
                            setForm({
                              ...form,
                              extraStationIds: on
                                ? form.extraStationIds.filter((x) => x !== st.id)
                                : [...form.extraStationIds, st.id],
                            })
                          }
                          className={`btn px-4 text-base ${
                            on
                              ? 'bg-brand-700 text-white hover:bg-brand-800'
                              : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                          }`}
                        >
                          {on && <Check className="h-5 w-5" aria-hidden />}
                          {st.name}
                        </button>
                      );
                    })}
                </div>
              </fieldset>
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Categoría">
                {(id) => (
                  <Select
                    id={id}
                    value={form.categoryId}
                    onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                  >
                    {cats.data!.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field
                label="IVA del plato"
                hint="Lo general es 15 %. Algunos productos van con 0 %."
              >
                {(id) => (
                  <Select
                    id={id}
                    value={form.iva}
                    onChange={(e) => setForm({ ...form, iva: e.target.value })}
                  >
                    <option value="">La general del restaurante</option>
                    {DISH_IVA_RATES_BP.map((bp) => (
                      <option key={bp} value={bp}>
                        {formatRate(bp)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
            <fieldset className="flex flex-col gap-2">
              <legend className="font-semibold">Opciones para elegir</legend>
              <p className="mb-1 text-sm text-slate-400">
                Guarnición, término, extras con precio… Los obligatorios no dejan pedir sin elegir.
              </p>
              <OptionGroupsEditor
                groups={form.optionGroups}
                onChange={(optionGroups) => setForm({ ...form, optionGroups })}
              />
            </fieldset>
            <PhotoPicker
              value={form.photoUrl}
              name={form.name}
              onChange={(photoUrl) => setForm({ ...form, photoUrl })}
            />
            <div className="flex items-center justify-between">
              <span className="font-semibold">Disponible</span>
              <Toggle
                checked={form.available}
                onChange={(v) => setForm({ ...form, available: v })}
                label="Disponible"
                onLabel="Disponible"
                offLabel="Agotado"
              />
            </div>
            <ErrorText>{formError ?? action.error}</ErrorText>
            <button type="submit" className="btn-primary" disabled={action.busy}>
              {action.busy ? 'Guardando…' : 'Guardar plato'}
            </button>
          </form>
        )}
      </Modal>
    </div>
  );
}

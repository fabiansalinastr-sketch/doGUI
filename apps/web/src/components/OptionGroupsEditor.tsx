import { Plus, Trash2 } from 'lucide-react';
import { MAX_OPTION_GROUPS, MAX_OPTION_NAME_LENGTH, MAX_OPTIONS_PER_GROUP } from '@dogui/shared';
import { TextInput, Toggle } from '@/components/ui';
import { type EditableGroup } from '@/lib/optionGroups';
import { uuid } from '@/lib/uuid';

/** Grupos sugeridos para empezar rápido. */
const PRESETS: { label: string; group: () => EditableGroup }[] = [
  {
    label: 'Guarnición',
    group: () => ({
      id: uuid(),
      name: 'Guarnición',
      required: true,
      max: '1',
      options: ['Ensalada', 'Patacones', 'Papas fritas', 'Arroz'].map((name) => ({
        id: uuid(),
        name,
        price: '',
        available: true,
      })),
    }),
  },
  {
    label: 'Término de la carne',
    group: () => ({
      id: uuid(),
      name: 'Término',
      required: true,
      max: '1',
      options: ['Término medio', 'Tres cuartos', 'Bien cocido'].map((name) => ({
        id: uuid(),
        name,
        price: '',
        available: true,
      })),
    }),
  },
  {
    label: 'Extras con precio',
    group: () => ({
      id: uuid(),
      name: 'Extras',
      required: false,
      max: '2',
      options: [
        { id: uuid(), name: 'Huevo frito', price: '1,00', available: true },
        { id: uuid(), name: 'Queso', price: '0,75', available: true },
      ],
    }),
  },
];

/** Editor de las opciones de un plato (Administrar → Menú). */
export function OptionGroupsEditor({
  groups,
  onChange,
}: {
  groups: EditableGroup[];
  onChange(groups: EditableGroup[]): void;
}) {
  const setGroup = (id: string, patch: Partial<EditableGroup>) =>
    onChange(groups.map((g) => (g.id === id ? { ...g, ...patch } : g)));
  const setOption = (gid: string, oid: string, patch: Partial<EditableGroup['options'][0]>) =>
    onChange(
      groups.map((g) =>
        g.id === gid
          ? { ...g, options: g.options.map((o) => (o.id === oid ? { ...o, ...patch } : o)) }
          : g,
      ),
    );

  return (
    <div className="flex flex-col gap-3">
      {groups.map((g) => (
        <div
          key={g.id}
          className="flex flex-col gap-3 rounded-2xl bg-slate-800/60 p-3 ring-1 ring-slate-700"
        >
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-[10rem] flex-1 flex-col gap-1">
              <span className="text-sm font-semibold text-slate-300">Grupo</span>
              <TextInput
                value={g.name}
                maxLength={MAX_OPTION_NAME_LENGTH}
                placeholder="Ej.: Guarnición"
                onChange={(e) => setGroup(g.id, { name: e.target.value })}
              />
            </label>
            <label className="flex w-24 flex-col gap-1">
              <span className="text-sm font-semibold text-slate-300">Máximo</span>
              <TextInput
                type="number"
                min={1}
                max={MAX_OPTIONS_PER_GROUP}
                value={g.max}
                onChange={(e) => setGroup(g.id, { max: e.target.value })}
              />
            </label>
            <button
              type="button"
              className="btn-secondary h-12 w-12 px-0 text-red-300"
              aria-label={`Quitar el grupo ${g.name}`}
              onClick={() => onChange(groups.filter((x) => x.id !== g.id))}
            >
              <Trash2 className="h-5 w-5" aria-hidden />
            </button>
          </div>
          <Toggle
            checked={g.required}
            onChange={(v) => setGroup(g.id, { required: v })}
            label={`${g.name || 'Grupo'} obligatorio`}
            onLabel="Obligatorio: hay que elegir"
            offLabel="Opcional"
          />
          <ul className="flex flex-col gap-2">
            {g.options.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-2">
                <TextInput
                  className="min-w-[8rem] flex-1"
                  value={o.name}
                  maxLength={MAX_OPTION_NAME_LENGTH}
                  placeholder="Opción"
                  aria-label="Nombre de la opción"
                  onChange={(e) => setOption(g.id, o.id, { name: e.target.value })}
                />
                <TextInput
                  className="w-24"
                  inputMode="decimal"
                  value={o.price}
                  placeholder="+ $0"
                  aria-label={`Precio extra de ${o.name}`}
                  onChange={(e) => setOption(g.id, o.id, { price: e.target.value })}
                />
                <button
                  type="button"
                  aria-pressed={!o.available}
                  className={`btn h-12 px-3 text-sm ${
                    o.available ? 'bg-slate-700 text-slate-200' : 'bg-red-900 text-red-100'
                  }`}
                  onClick={() => setOption(g.id, o.id, { available: !o.available })}
                  title="Marcar como agotada por hoy"
                >
                  {o.available ? 'Disponible' : 'Agotada'}
                </button>
                <button
                  type="button"
                  className="btn h-12 w-12 px-0 text-red-300"
                  aria-label={`Quitar ${o.name}`}
                  onClick={() =>
                    setGroup(g.id, { options: g.options.filter((x) => x.id !== o.id) })
                  }
                >
                  <Trash2 className="h-5 w-5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          {g.options.length < MAX_OPTIONS_PER_GROUP && (
            <button
              type="button"
              className="btn-secondary self-start text-base"
              onClick={() =>
                setGroup(g.id, {
                  options: [...g.options, { id: uuid(), name: '', price: '', available: true }],
                })
              }
            >
              <Plus className="h-5 w-5" aria-hidden /> Opción
            </button>
          )}
        </div>
      ))}
      {groups.length < MAX_OPTION_GROUPS && (
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              className="btn-secondary text-base"
              onClick={() => onChange([...groups, p.group()])}
            >
              <Plus className="h-5 w-5" aria-hidden /> {p.label}
            </button>
          ))}
          <button
            type="button"
            className="btn-secondary text-base"
            onClick={() =>
              onChange([
                ...groups,
                {
                  id: uuid(),
                  name: '',
                  required: false,
                  max: '1',
                  options: [{ id: uuid(), name: '', price: '', available: true }],
                },
              ])
            }
          >
            <Plus className="h-5 w-5" aria-hidden /> Grupo vacío
          </button>
        </div>
      )}
    </div>
  );
}

import { useMemo, useState } from 'react';
import {
  BellRing,
  ChefHat,
  ClipboardCheck,
  Copy,
  Flame,
  History,
  Pencil,
  Plus,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import {
  INGREDIENT_UNITS,
  UNIT_INFO,
  foodCostLevel,
  formatCents,
  formatQty,
  parseToCents,
  type DishCostDto,
  type DishOptionCostDto,
  MOVEMENT_LABEL,
  WASTE_REASONS,
  type KitchenCountDto,
  type KitchenLossesDto,
  type ShoppingListDto,
  type IngredientDto,
  type IngredientMovementDto,
  type KitchenSettingsDto,
  type IngredientPurchasesDto,
  type IngredientUnit,
} from '@dogui/shared';
import { ErrorText, Field, Modal, Select, TextInput, Toggle } from '@/components/ui';
import { useAction, useApiGet } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';
import { ic } from '@/lib/icon';

type Tab = 'platos' | 'ingredientes' | 'compras' | 'faltantes' | 'conteo';

/** Centavos con fracción → «$1,56». */
const money = (c: number) => formatCents(Math.round(c));
const parseQty = (s: string) => {
  const n = Number(s.replace(',', '.').trim());
  return Number.isFinite(n) && n > 0 ? n : null;
};
const LEVEL_STYLE = {
  BIEN: 'bg-emerald-600 text-white',
  ATENCION: 'bg-amber-500 text-slate-950',
  ALTO: 'bg-red-600 text-white',
} as const;

/** Precio por kilo, litro o unidad. */
const bigPrice = (i: { unit: IngredientUnit; unitCost: number }) =>
  `${money(i.unitCost * UNIT_INFO[i.unit].factor)} / ${UNIT_INFO[i.unit].big}`;

/** Inventario de cocina: ingredientes con existencias, recetas, costo por plato y compras. */
export function AdminCocinaPage() {
  const [tab, setTab] = useState<Tab>('platos');
  const ingredients = useApiGet<IngredientDto[]>('/kitchen/ingredients');
  const dishes = useApiGet<DishCostDto[]>('/kitchen/dishes');

  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <ChefHat className="h-7 w-7 text-brand-400" aria-hidden /> Inventario de cocina
        </h1>
        <p className="text-slate-400">
          Registra tus ingredientes y la receta de cada plato para saber cuánto te cuesta y cuánto
          ganas.
        </p>
      </div>
      <StockSection
        lowCount={ingredients.data?.filter((i) => i.low).length ?? 0}
        onGoIngredients={() => setTab('ingredientes')}
      />
      <div className="flex flex-wrap gap-2" role="tablist">
        {(
          [
            ['platos', 'Costo por plato'],
            ['ingredientes', 'Ingredientes'],
            ['compras', 'Compras'],
            ['faltantes', 'Por comprar'],
            ['conteo', 'Conteo y pérdidas'],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={tab === v}
            onClick={() => setTab(v)}
            className={tab === v ? 'btn-selected' : 'btn-secondary'}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'platos' && (
        <DishesTab
          dishes={dishes}
          ingredients={ingredients.data ?? []}
          onGoIngredients={() => setTab('ingredientes')}
          onRecipeSaved={() => void ingredients.reload()}
        />
      )}
      {tab === 'ingredientes' && (
        <IngredientsTab ingredients={ingredients} onChange={() => void dishes.reload()} />
      )}
      {tab === 'faltantes' && <ShoppingTab />}
      {tab === 'conteo' && (
        <CountTab
          ingredients={ingredients.data ?? []}
          onSaved={() => {
            void ingredients.reload();
          }}
        />
      )}
      {tab === 'compras' && (
        <PurchasesTab
          ingredients={ingredients.data ?? []}
          onChange={() => {
            void ingredients.reload();
            void dishes.reload();
          }}
        />
      )}
    </>
  );
}

// ─────────────────────────── Costo por plato ───────────────────────────

function DishesTab({
  dishes,
  ingredients,
  onGoIngredients,
  onRecipeSaved,
}: {
  dishes: ReturnType<typeof useApiGet<DishCostDto[]>>;
  ingredients: IngredientDto[];
  onGoIngredients(): void;
  onRecipeSaved(): void;
}) {
  const [editing, setEditing] = useState<{
    dish: DishCostDto;
    option?: DishOptionCostDto;
  } | null>(null);
  if (!dishes.data) {
    return dishes.error ? (
      <ErrorText>{dishes.error}</ErrorText>
    ) : (
      <p className="text-slate-400">Cargando…</p>
    );
  }
  const list = dishes.data;
  const withRecipe = list.filter((d) => d.costCents !== null);
  const avg =
    withRecipe.length > 0
      ? withRecipe.reduce((a, d) => a + (d.foodCostPct ?? 0), 0) / withRecipe.length
      : null;

  return (
    <>
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <div className="rounded-2xl bg-slate-900 p-4">
          <p className="text-sm font-semibold text-slate-400">Platos con receta</p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums">
            {withRecipe.length} de {list.length}
          </p>
        </div>
        <div className="rounded-2xl bg-slate-900 p-4">
          <p className="text-sm font-semibold text-slate-400">Costo promedio</p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums">
            {avg === null ? '—' : `${avg.toFixed(1).replace('.', ',')} %`}
          </p>
        </div>
        <div className="col-span-2 rounded-2xl bg-slate-900 p-4 text-sm text-slate-400 lg:col-span-1">
          <b className="text-slate-200">Referencia:</b> hasta 35 % está bien; de 35 a 45 %, revisa
          precio o porción; más de 45 %, ese plato deja poco.
        </div>
      </section>

      {ingredients.length === 0 && (
        <p className="rounded-xl bg-amber-500/15 p-3 text-amber-200">
          Primero crea tus ingredientes con su precio.{' '}
          <button type="button" className="font-bold underline" onClick={onGoIngredients}>
            Ir a Ingredientes
          </button>
        </p>
      )}

      <ul className="flex flex-col gap-2">
        {list.map((d) => {
          const level = d.foodCostPct === null ? null : foodCostLevel(d.foodCostPct);
          return (
            <li
              key={d.dishId}
              className="flex flex-wrap items-center gap-3 rounded-2xl bg-slate-900 p-4"
            >
              <div className="min-w-0 flex-1 basis-full sm:basis-auto">
                <p className="font-bold">{d.name}</p>
                <p className="text-sm text-slate-400">
                  {d.categoryName} · {formatCents(d.priceCents)}
                  {d.soldLast30 > 0 ? ` · ${d.soldLast30} vendidos en 30 días` : ''}
                </p>
                {d.costCents !== null && (
                  <p className="mt-1 text-sm text-slate-300">
                    Costo {money(d.costCents)} · Ganas {money(d.marginCents ?? 0)} por plato
                    {d.soldLast30 > 0
                      ? ` · ${money((d.marginCents ?? 0) * d.soldLast30)} en 30 días`
                      : ''}
                  </p>
                )}
              </div>
              {level && (
                <span
                  className={`rounded-full px-3 py-1 font-bold tabular-nums ${LEVEL_STYLE[level]}`}
                >
                  {d.foodCostPct?.toFixed(1).replace('.', ',')} %
                </span>
              )}
              <button
                type="button"
                className={d.costCents === null ? 'btn-primary' : 'btn-secondary'}
                disabled={ingredients.length === 0}
                onClick={() => setEditing({ dish: d })}
              >
                <Pencil className={ic} aria-hidden />{' '}
                {d.costCents === null ? 'Poner receta' : 'Receta'}
              </button>
              {d.options.length > 0 && (
                <ul className="flex basis-full flex-col gap-1 border-t border-slate-800 pt-2">
                  {d.options.map((o) => (
                    <li key={o.optionId} className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="min-w-0 flex-1">
                        <span className="text-slate-400">{o.groupName}: </span>
                        <b>{o.priceCents > 0 ? `+ ${o.name}` : o.name}</b>
                        {o.priceCents > 0 && (
                          <span className="text-slate-400"> ({formatCents(o.priceCents)})</span>
                        )}
                        <span className="text-slate-300">
                          {o.costCents === null
                            ? ' · sin receta'
                            : ` · cuesta ${money(o.costCents)}${
                                o.priceCents > 0
                                  ? ` · ganas ${money(o.netPriceCents - o.costCents)}`
                                  : ''
                              }`}
                        </span>
                      </span>
                      <button
                        type="button"
                        className="btn-secondary min-h-0 px-3 py-1.5 text-sm"
                        disabled={ingredients.length === 0}
                        onClick={() => setEditing({ dish: d, option: o })}
                      >
                        <Pencil className="h-4 w-4" aria-hidden /> Receta
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      {list.length === 0 && <p className="text-slate-400">Aún no tienes platos en el menú.</p>}

      {editing && (
        <RecipeModal
          key={editing.option?.optionId ?? editing.dish.dishId}
          dish={editing.dish}
          option={editing.option}
          ingredients={ingredients}
          onClose={() => setEditing(null)}
          onSaved={(d) => {
            dishes.setData(list.map((x) => (x.dishId === d.dishId ? d : x)));
            setEditing(null);
            onRecipeSaved();
          }}
        />
      )}
    </>
  );
}

interface Line {
  ingredientId: string;
  qty: string;
  /** true = cargada en kg / l. */
  big: boolean;
}

function RecipeModal({
  dish,
  option,
  ingredients,
  onClose,
  onSaved,
}: {
  dish: DishCostDto;
  /** Si viene, se edita la receta de esa opción (extra o guarnición). */
  option?: DishOptionCostDto;
  ingredients: IngredientDto[];
  onClose(): void;
  onSaved(d: DishCostDto): void;
}) {
  const recipe = option ? option.recipe : dish.recipe;
  const netPrice = option ? option.netPriceCents : dish.netPriceCents;
  const byId = useMemo(() => new Map(ingredients.map((i) => [i.id, i])), [ingredients]);
  const [lines, setLines] = useState<Line[]>(() =>
    recipe.length
      ? recipe.map((r) => ({
          ingredientId: r.ingredientId,
          qty: String(r.quantity),
          big: false,
        }))
      : [{ ingredientId: '', qty: '', big: false }],
  );
  const act = useAction();
  const set = (i: number, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const baseQty = (l: Line) => {
    const q = parseQty(l.qty);
    const ing = byId.get(l.ingredientId);
    if (q === null || !ing) return null;
    return l.big ? q * UNIT_INFO[ing.unit].factor : q;
  };
  const total = lines.reduce((a, l) => {
    const q = baseQty(l);
    const ing = byId.get(l.ingredientId);
    return q !== null && ing ? a + q * ing.unitCost : a;
  }, 0);

  async function save() {
    const filled = lines.filter((l) => l.ingredientId || l.qty);
    const items = filled.map((l) => ({ ingredientId: l.ingredientId, quantity: baseQty(l) }));
    if (items.some((i) => !i.ingredientId || i.quantity === null)) {
      act.setError('Completa el ingrediente y la cantidad de cada línea.');
      return;
    }
    const r = await act.run(() =>
      apiFetch<DishCostDto>(
        option
          ? `/kitchen/dishes/${dish.dishId}/options/${encodeURIComponent(option.optionId)}/recipe`
          : `/kitchen/dishes/${dish.dishId}/recipe`,
        {
          method: 'PUT',
          body: { items },
        },
      ),
    );
    if (r) onSaved(r);
  }

  const pct = netPrice > 0 ? (total / netPrice) * 100 : 0;
  return (
    <Modal
      open
      title={option ? `${dish.name}: ${option.name}` : `Receta: ${dish.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn-secondary flex-1" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn-primary flex-1"
            disabled={act.busy}
            onClick={() => void save()}
          >
            Guardar receta
          </button>
        </>
      }
    >
      <p className="text-slate-400">
        {option ? (
          <>
            Lo que <b>agrega</b> «{option.name}» a una porción (además de la receta del plato).
          </>
        ) : (
          <>
            Cantidades para <b>una porción</b>.
          </>
        )}
      </p>
      {lines.map((l, i) => {
        const ing = byId.get(l.ingredientId);
        const q = baseQty(l);
        return (
          <div key={i} className="flex flex-col gap-2 rounded-xl bg-slate-800 p-3">
            <Select
              aria-label="Ingrediente"
              value={l.ingredientId}
              onChange={(e) => set(i, { ingredientId: e.target.value, big: false })}
            >
              <option value="">Elige un ingrediente…</option>
              {ingredients.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </Select>
            <div className="flex items-center gap-2">
              <div className="w-28 shrink-0">
                <TextInput
                  aria-label="Cantidad"
                  inputMode="decimal"
                  placeholder="0"
                  value={l.qty}
                  onChange={(e) => set(i, { qty: e.target.value })}
                />
              </div>
              <div className="w-24 shrink-0">
                {ing && ing.unit !== 'UNIDAD' ? (
                  <Select
                    aria-label="Unidad"
                    value={l.big ? 'big' : 'base'}
                    onChange={(e) => set(i, { big: e.target.value === 'big' })}
                  >
                    <option value="base">{UNIT_INFO[ing.unit].base}</option>
                    <option value="big">{UNIT_INFO[ing.unit].big}</option>
                  </Select>
                ) : (
                  <span className="text-slate-400">{ing ? 'unidad' : ''}</span>
                )}
              </div>
              <span className="flex-1 text-right font-semibold tabular-nums text-slate-200">
                {q !== null && ing ? money(q * ing.unitCost) : '—'}
              </span>
              <button
                type="button"
                className="btn px-3 text-slate-400 hover:bg-slate-700"
                aria-label="Quitar ingrediente"
                onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}
              >
                <Trash2 className={ic} aria-hidden />
              </button>
            </div>
          </div>
        );
      })}
      <button
        type="button"
        className="btn-secondary self-start"
        onClick={() => setLines((ls) => [...ls, { ingredientId: '', qty: '', big: false }])}
      >
        <Plus className={ic} aria-hidden /> Agregar ingrediente
      </button>
      <div className="rounded-xl bg-slate-800 p-3">
        <p className="flex justify-between text-lg font-bold">
          <span>{option ? 'Costo de la opción' : 'Costo por porción'}</span>
          <span className="tabular-nums">{money(total)}</span>
        </p>
        {netPrice > 0 ? (
          <>
            <p className="flex justify-between text-slate-400">
              <span>Precio sin IVA</span>
              <span className="tabular-nums">{money(netPrice)}</span>
            </p>
            <p className="flex justify-between text-slate-400">
              <span>Costo de comida</span>
              <span className="tabular-nums">{pct.toFixed(1).replace('.', ',')} %</span>
            </p>
          </>
        ) : (
          <p className="text-sm text-slate-400">
            No suma al precio: su costo sale del precio del plato.
          </p>
        )}
      </div>
      {act.error && <ErrorText>{act.error}</ErrorText>}
    </Modal>
  );
}

// ─────────────────────────── Ingredientes ───────────────────────────

function IngredientsTab({
  ingredients,
  onChange,
}: {
  ingredients: ReturnType<typeof useApiGet<IngredientDto[]>>;
  onChange(): void;
}) {
  const [name, setName] = useState('');
  const [unit, setUnit] = useState<IngredientUnit>('G');
  const [price, setPrice] = useState('');
  const act = useAction();

  async function create() {
    const cents = price.trim() ? parseToCents(price) : 0;
    if (cents === null) {
      act.setError('Escribe el precio como 4,50.');
      return;
    }
    const r = await act.run(() =>
      apiFetch<IngredientDto>('/kitchen/ingredients', {
        method: 'POST',
        body: { name, unit, costPerBigUnitCents: cents },
      }),
    );
    if (r) {
      setName('');
      setPrice('');
      void ingredients.reload();
    }
  }

  async function editPrice(i: IngredientDto) {
    const v = window.prompt(
      `Precio de ${i.name} por ${UNIT_INFO[i.unit].big} (ej.: 4,50)`,
      ((i.unitCost * UNIT_INFO[i.unit].factor) / 100).toFixed(2).replace('.', ','),
    );
    if (v === null) return;
    const cents = parseToCents(v);
    if (cents === null) {
      act.setError('Escribe el precio como 4,50.');
      return;
    }
    const r = await act.run(() =>
      apiFetch(`/kitchen/ingredients/${i.id}`, {
        method: 'PATCH',
        body: { costPerBigUnitCents: cents },
      }),
    );
    if (r) {
      void ingredients.reload();
      onChange();
    }
  }

  const [history, setHistory] = useState<IngredientDto | null>(null);
  const [waste, setWaste] = useState<IngredientDto | null>(null);
  // Primero lo que se está acabando.
  const sorted = [...(ingredients.data ?? [])].sort(
    (a, b) => Number(b.low) - Number(a.low) || a.name.localeCompare(b.name),
  );

  /** Pide una cantidad en la unidad grande (kg, l) o en unidades; devuelve la base. */
  function askQty(
    question: string,
    i: IngredientDto,
    current: number | null,
  ): number | null | undefined {
    const u = UNIT_INFO[i.unit];
    const v = window.prompt(
      `${question} (en ${u.big === 'unidad' ? 'unidades' : u.big})`,
      current === null
        ? ''
        : String(Math.round((current / u.factor) * 1000) / 1000).replace('.', ','),
    );
    if (v === null) return undefined;
    if (!v.trim()) return null;
    const n = Number(v.replace(',', '.').trim());
    if (!Number.isFinite(n) || n < 0) {
      act.setError('Escribe un número, por ejemplo 2,5.');
      return undefined;
    }
    return n * u.factor;
  }

  async function count(i: IngredientDto) {
    const q = askQty(`¿Cuánto ${i.name} hay ahora?`, i, i.stock);
    if (q === undefined || q === null) return;
    const r = await act.run(() =>
      apiFetch(`/kitchen/ingredients/${i.id}/adjust`, {
        method: 'POST',
        body: { stock: q, note: 'Conteo' },
      }),
    );
    if (r) {
      void ingredients.reload();
      onChange();
    }
  }

  async function editMin(i: IngredientDto) {
    const q = askQty(
      `Avisar cuando quede poco ${i.name}. Mínimo (vacío = sin aviso)`,
      i,
      i.minStock,
    );
    if (q === undefined) return;
    const r = await act.run(() =>
      apiFetch(`/kitchen/ingredients/${i.id}`, { method: 'PATCH', body: { minStock: q } }),
    );
    if (r) {
      void ingredients.reload();
      onChange();
    }
  }

  async function remove(i: IngredientDto) {
    if (!window.confirm(`¿Quitar «${i.name}»?`)) return;
    const r = await act.run(() => apiFetch(`/kitchen/ingredients/${i.id}`, { method: 'DELETE' }));
    if (r) void ingredients.reload();
  }

  return (
    <>
      <section className="flex flex-col gap-3 rounded-2xl bg-slate-900 p-5">
        <h2 className="text-xl font-bold">Nuevo ingrediente</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Nombre">
            {(id) => (
              <TextInput
                id={id}
                placeholder="Pollo, arroz, aceite…"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <Field label="Se mide en">
            {(id) => (
              <Select
                id={id}
                value={unit}
                onChange={(e) => setUnit(e.target.value as IngredientUnit)}
              >
                {INGREDIENT_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {UNIT_INFO[u].label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={`Precio por ${UNIT_INFO[unit].big}`} hint="Lo que te cuesta comprarlo.">
            {(id) => (
              <TextInput
                id={id}
                inputMode="decimal"
                placeholder="4,50"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            )}
          </Field>
        </div>
        <button
          type="button"
          className="btn-primary self-start"
          disabled={!name.trim() || act.busy}
          onClick={() => void create()}
        >
          <Plus className={ic} aria-hidden /> Agregar
        </button>
        {act.error && <ErrorText>{act.error}</ErrorText>}
      </section>

      {ingredients.error && <ErrorText>{ingredients.error}</ErrorText>}
      <ul className="divide-y divide-slate-800 rounded-2xl bg-slate-900 px-4">
        {sorted.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-2 py-3">
            <div className="min-w-0 flex-1 basis-full sm:basis-auto">
              <p className="flex flex-wrap items-center gap-2 font-bold">
                {i.name}
                {i.low && (
                  <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">
                    Por acabarse
                  </span>
                )}
              </p>
              <p className={`text-sm ${i.stock < 0 || i.low ? 'text-red-300' : 'text-slate-300'}`}>
                Hay {formatQty(i.stock, i.unit)}
                {i.minStock !== null ? ` · mínimo ${formatQty(i.minStock, i.unit)}` : ''}
              </p>
              <p className="text-sm text-slate-400">
                {bigPrice(i)}
                {i.usedIn > 0
                  ? ` · en ${i.usedIn} ${i.usedIn === 1 ? 'plato' : 'platos'}`
                  : ' · sin usar'}
              </p>
            </div>
            <button type="button" className="btn-secondary" onClick={() => void count(i)}>
              <ClipboardCheck className={ic} aria-hidden /> Contar
            </button>
            <button type="button" className="btn-secondary" onClick={() => void editMin(i)}>
              <BellRing className={ic} aria-hidden /> Mínimo
            </button>
            <button type="button" className="btn-secondary" onClick={() => void editPrice(i)}>
              <Pencil className={ic} aria-hidden /> Precio
            </button>
            <button type="button" className="btn-secondary" onClick={() => setWaste(i)}>
              <Flame className={ic} aria-hidden /> Merma
            </button>
            <button type="button" className="btn-secondary" onClick={() => setHistory(i)}>
              <History className={ic} aria-hidden /> Historial
            </button>
            <button
              type="button"
              className="btn px-3 text-slate-400 hover:bg-slate-800"
              aria-label={`Quitar ${i.name}`}
              onClick={() => void remove(i)}
            >
              <Trash2 className={ic} aria-hidden />
            </button>
          </li>
        ))}
        {ingredients.data?.length === 0 && (
          <li className="py-4 text-slate-400">Aún no hay ingredientes.</li>
        )}
      </ul>
      {history && <HistoryModal ingredient={history} onClose={() => setHistory(null)} />}
      {waste && (
        <WasteModal
          ingredient={waste}
          onClose={() => setWaste(null)}
          onSaved={() => {
            setWaste(null);
            void ingredients.reload();
          }}
        />
      )}
    </>
  );
}

// ─────────────────────────── Compras ───────────────────────────

function PurchasesTab({
  ingredients,
  onChange,
}: {
  ingredients: IngredientDto[];
  onChange(): void;
}) {
  const p = useApiGet<IngredientPurchasesDto>('/kitchen/purchases');
  const [ingredientId, setIngredientId] = useState('');
  const [qty, setQty] = useState('');
  const [big, setBig] = useState(true);
  const [total, setTotal] = useState('');
  const [supplier, setSupplier] = useState('');
  const act = useAction();
  const ing = ingredients.find((i) => i.id === ingredientId);

  async function save() {
    const q = parseQty(qty);
    const cents = parseToCents(total);
    if (!ing || q === null || cents === null) {
      act.setError('Completa el ingrediente, la cantidad y el valor pagado.');
      return;
    }
    const quantity = big && ing.unit !== 'UNIDAD' ? q * UNIT_INFO[ing.unit].factor : q;
    const r = await act.run(() =>
      apiFetch<IngredientPurchasesDto>('/kitchen/purchases', {
        method: 'POST',
        body: { ingredientId, quantity, totalCents: cents, supplier },
      }),
    );
    if (r) {
      p.setData(r);
      setQty('');
      setTotal('');
      onChange();
    }
  }

  return (
    <>
      <section className="flex flex-col gap-3 rounded-2xl bg-slate-900 p-5">
        <h2 className="flex items-center gap-2 text-xl font-bold">
          <ShoppingCart className="h-6 w-6 text-brand-400" aria-hidden /> Registrar compra
        </h2>
        <p className="text-slate-400">
          Al registrar una compra, el precio del ingrediente se actualiza y los costos de tus platos
          también.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Ingrediente">
            {(id) => (
              <Select
                id={id}
                value={ingredientId}
                onChange={(e) => setIngredientId(e.target.value)}
              >
                <option value="">Elige…</option>
                {ingredients.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Cantidad comprada">
            {(id) => (
              <div className="flex gap-2">
                <TextInput
                  id={id}
                  inputMode="decimal"
                  placeholder="5"
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                />
                {ing && ing.unit !== 'UNIDAD' && (
                  <Select
                    aria-label="Unidad"
                    className="w-24"
                    value={big ? 'big' : 'base'}
                    onChange={(e) => setBig(e.target.value === 'big')}
                  >
                    <option value="big">{UNIT_INFO[ing.unit].big}</option>
                    <option value="base">{UNIT_INFO[ing.unit].base}</option>
                  </Select>
                )}
              </div>
            )}
          </Field>
          <Field label="Valor pagado ($)">
            {(id) => (
              <TextInput
                id={id}
                inputMode="decimal"
                placeholder="22,50"
                value={total}
                onChange={(e) => setTotal(e.target.value)}
              />
            )}
          </Field>
          <Field label="Proveedor (opcional)">
            {(id) => (
              <TextInput id={id} value={supplier} onChange={(e) => setSupplier(e.target.value)} />
            )}
          </Field>
        </div>
        <button
          type="button"
          className="btn-primary self-start"
          disabled={act.busy || !ingredientId}
          onClick={() => void save()}
        >
          <Plus className={ic} aria-hidden /> Guardar compra
        </button>
        {act.error && <ErrorText>{act.error}</ErrorText>}
      </section>

      {p.data && (
        <section className="flex flex-col gap-2 rounded-2xl bg-slate-900 p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xl font-bold">Últimas compras</h2>
            <p className="text-slate-300">
              Este mes: <b className="tabular-nums">{formatCents(p.data.monthTotalCents)}</b>
            </p>
          </div>
          <ul className="divide-y divide-slate-800">
            {p.data.purchases.map((x) => (
              <li key={x.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  <b>{x.ingredientName}</b> · {formatQty(x.quantity, x.unit)}
                  {x.supplier ? ` · ${x.supplier}` : ''}
                  <span className="block text-sm text-slate-400">
                    {new Date(x.createdAt).toLocaleDateString('es-EC')} · {x.createdByName}
                  </span>
                </span>
                <span className="font-bold tabular-nums">{formatCents(x.totalCents)}</span>
              </li>
            ))}
            {p.data.purchases.length === 0 && (
              <li className="py-3 text-slate-400">Aún no hay compras registradas.</li>
            )}
          </ul>
        </section>
      )}
    </>
  );
}

function HistoryModal({ ingredient, onClose }: { ingredient: IngredientDto; onClose(): void }) {
  const m = useApiGet<IngredientMovementDto[]>(`/kitchen/ingredients/${ingredient.id}/movements`);
  return (
    <Modal open title={`Historial: ${ingredient.name}`} onClose={onClose}>
      <p className="text-slate-300">Hay {formatQty(ingredient.stock, ingredient.unit)}.</p>
      {m.error && <ErrorText>{m.error}</ErrorText>}
      <ul className="divide-y divide-slate-800">
        {m.data?.map((x) => (
          <li key={x.id} className="flex justify-between gap-3 py-2">
            <span>
              <b>{MOVEMENT_LABEL[x.type]}</b>
              {x.dishName ? ` · ${x.dishName}` : ''}
              {x.note ? ` · ${x.note}` : ''}
              <span className="block text-sm text-slate-400">
                {new Date(x.createdAt).toLocaleString('es-EC')}
                {x.byName ? ` · ${x.byName}` : ''}
              </span>
            </span>
            <span
              className={`shrink-0 font-bold tabular-nums ${x.quantity < 0 ? 'text-red-300' : 'text-emerald-300'}`}
            >
              {x.quantity > 0 ? '+' : '−'}
              {formatQty(Math.abs(x.quantity), ingredient.unit)}
            </span>
          </li>
        ))}
        {m.data?.length === 0 && <li className="py-3 text-slate-400">Sin movimientos todavía.</li>}
      </ul>
    </Modal>
  );
}

/** Interruptor del descuento automático y aviso de lo que se está acabando. */
function StockSection({
  lowCount,
  onGoIngredients,
}: {
  lowCount: number;
  onGoIngredients(): void;
}) {
  const st = useApiGet<KitchenSettingsDto>('/kitchen/settings');
  const act = useAction();
  if (!st.data) return null;
  const d = st.data;
  async function toggle() {
    const r = await act.run(() =>
      apiFetch<KitchenSettingsDto>('/kitchen/settings', {
        method: 'PUT',
        body: { stockEnabled: !d.stockEnabled },
      }),
    );
    if (r) st.setData(r);
  }
  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-slate-900 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-lg font-bold">Descontar ingredientes al vender</span>
        <Toggle
          label="Descontar ingredientes al vender"
          checked={d.stockEnabled}
          disabled={act.busy}
          onChange={() => void toggle()}
          onLabel="Activado"
          offLabel="Apagado"
        />
      </div>
      <p className="text-sm text-slate-400">
        {d.stockEnabled
          ? 'Cada plato que se envía a cocina resta los ingredientes de su receta. Si se cancela antes de prepararse, vuelven.'
          : 'Actívalo cuando tengas las recetas y hayas contado lo que hay (botón «Contar» en Ingredientes).'}
      </p>
      {lowCount > 0 && (
        <p className="rounded-xl bg-red-500/15 p-3 font-semibold text-red-200">
          {lowCount === 1
            ? '1 ingrediente se está acabando.'
            : `${lowCount} ingredientes se están acabando.`}{' '}
          <button type="button" className="underline" onClick={onGoIngredients}>
            Ver
          </button>
        </p>
      )}
      {act.error && <ErrorText>{act.error}</ErrorText>}
    </section>
  );
}

/** Pide una cantidad en kg / l / unidades con selector y la devuelve en la unidad base. */
function useQtyInput(unit: IngredientUnit) {
  const [qty, setQty] = useState('');
  const [big, setBig] = useState(unit !== 'UNIDAD');
  const q = parseQty(qty);
  const base = q === null ? null : big && unit !== 'UNIDAD' ? q * UNIT_INFO[unit].factor : q;
  const input = (id?: string) => (
    <div className="flex gap-2">
      <TextInput
        id={id}
        inputMode="decimal"
        placeholder="0"
        value={qty}
        onChange={(e) => setQty(e.target.value)}
      />
      {unit !== 'UNIDAD' ? (
        <div className="w-24 shrink-0">
          <Select
            aria-label="Unidad"
            value={big ? 'big' : 'base'}
            onChange={(e) => setBig(e.target.value === 'big')}
          >
            <option value="big">{UNIT_INFO[unit].big}</option>
            <option value="base">{UNIT_INFO[unit].base}</option>
          </Select>
        </div>
      ) : (
        <span className="self-center text-slate-400">unidades</span>
      )}
    </div>
  );
  return { base, input };
}

function WasteModal({
  ingredient,
  onClose,
  onSaved,
}: {
  ingredient: IngredientDto;
  onClose(): void;
  onSaved(): void;
}) {
  const q = useQtyInput(ingredient.unit);
  const [reason, setReason] = useState<string>(WASTE_REASONS[0]);
  const [other, setOther] = useState('');
  const act = useAction();
  const finalReason = reason === 'Otro' ? other.trim() : reason;
  async function save() {
    if (q.base === null || q.base <= 0) {
      act.setError('Escribe cuánto se perdió.');
      return;
    }
    const r = await act.run(() =>
      apiFetch(`/kitchen/ingredients/${ingredient.id}/waste`, {
        method: 'POST',
        body: { quantity: q.base, reason: finalReason },
      }),
    );
    if (r) onSaved();
  }
  return (
    <Modal
      open
      title={`Merma: ${ingredient.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn-secondary flex-1" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn-primary flex-1"
            disabled={act.busy || finalReason.length < 3}
            onClick={() => void save()}
          >
            Registrar merma
          </button>
        </>
      }
    >
      <p className="text-slate-400">
        Lo que se dañó, venció o botó. Sale del inventario y cuenta como pérdida del mes.
      </p>
      <Field label="Cantidad perdida">{(id) => q.input(id)}</Field>
      <Field label="Motivo">
        {(id) => (
          <Select id={id} value={reason} onChange={(e) => setReason(e.target.value)}>
            {[...WASTE_REASONS, 'Otro'].map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {reason === 'Otro' && (
        <Field label="¿Qué pasó?">
          {(id) => <TextInput id={id} value={other} onChange={(e) => setOther(e.target.value)} />}
        </Field>
      )}
      {q.base !== null && (
        <p className="text-slate-300">
          Pérdida: <b>{money(q.base * ingredient.unitCost)}</b>
        </p>
      )}
      {act.error && <ErrorText>{act.error}</ErrorText>}
    </Modal>
  );
}

// ─────────────────────────── Por comprar ───────────────────────────

function ShoppingTab() {
  const sl = useApiGet<ShoppingListDto>('/kitchen/shopping-list');
  const [copied, setCopied] = useState(false);
  if (!sl.data) {
    return sl.error ? (
      <ErrorText>{sl.error}</ErrorText>
    ) : (
      <p className="text-slate-400">Cargando…</p>
    );
  }
  const d = sl.data;
  const text = d.groups
    .map(
      (g) =>
        `*${g.supplier ?? 'Sin proveedor'}*\n` +
        g.items.map((i) => `- ${i.name}: ${formatQty(i.suggested, i.unit)}`).join('\n'),
    )
    .join('\n\n');
  async function copy() {
    try {
      await navigator.clipboard.writeText(`Lista de compras\n\n${text}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* el navegador no dejó copiar */
    }
  }
  if (d.groups.length === 0) {
    return (
      <p className="rounded-2xl bg-slate-900 p-5 text-slate-400">
        Nada por comprar. Aquí aparecen los ingredientes que llegan a su mínimo (ponlo con el botón
        «Mínimo» en Ingredientes).
      </p>
    );
  }
  return (
    <>
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-900 p-5">
        <div>
          <p className="text-sm font-semibold text-slate-400">Costo estimado</p>
          <p className="text-2xl font-extrabold tabular-nums">{money(d.totalCents)}</p>
          <p className="text-sm text-slate-400">
            Para llegar al doble del mínimo, al último precio.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary" onClick={() => void copy()}>
            <Copy className={ic} aria-hidden /> {copied ? 'Copiada' : 'Copiar lista'}
          </button>
          <a
            className="btn-primary"
            href={`https://wa.me/?text=${encodeURIComponent(`Lista de compras\n\n${text}`)}`}
            target="_blank"
            rel="noreferrer"
          >
            Enviar por WhatsApp
          </a>
        </div>
      </section>
      {d.groups.map((g) => (
        <section
          key={g.supplier ?? '-'}
          className="flex flex-col gap-2 rounded-2xl bg-slate-900 p-5"
        >
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-xl font-bold">{g.supplier ?? 'Sin proveedor'}</h2>
            <span className="font-bold tabular-nums">{money(g.totalCents)}</span>
          </div>
          <ul className="divide-y divide-slate-800">
            {g.items.map((i) => (
              <li key={i.ingredientId} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  <b>{i.name}</b>: comprar {formatQty(i.suggested, i.unit)}
                  <span className="block text-sm text-slate-400">
                    Hay {formatQty(i.stock, i.unit)} · mínimo {formatQty(i.minStock, i.unit)}
                  </span>
                </span>
                <span className="tabular-nums text-slate-300">{money(i.estCents)}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

// ─────────────────────────── Conteo y pérdidas ───────────────────────────

function CountTab({ ingredients, onSaved }: { ingredients: IngredientDto[]; onSaved(): void }) {
  const counts = useApiGet<KitchenCountDto[]>('/kitchen/counts');
  const losses = useApiGet<KitchenLossesDto>('/kitchen/losses');
  const [values, setValues] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [result, setResult] = useState<KitchenCountDto | null>(null);
  const act = useAction();

  async function save() {
    const lines: { ingredientId: string; counted: number }[] = [];
    for (const i of ingredients) {
      const v = values[i.id]?.trim();
      if (!v) continue;
      const n = Number(v.replace(',', '.'));
      if (!Number.isFinite(n) || n < 0) {
        act.setError(`Revisa lo contado de ${i.name}.`);
        return;
      }
      lines.push({ ingredientId: i.id, counted: n * UNIT_INFO[i.unit].factor });
    }
    if (lines.length === 0) {
      act.setError('Escribe lo contado de al menos un ingrediente.');
      return;
    }
    const r = await act.run(() =>
      apiFetch<KitchenCountDto>('/kitchen/counts', { method: 'POST', body: { lines, note } }),
    );
    if (r) {
      setResult(r);
      setValues({});
      setNote('');
      void counts.reload();
      void losses.reload();
      onSaved();
    }
  }

  const l = losses.data;
  return (
    <>
      {l && (
        <section className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-slate-900 p-4">
            <p className="text-sm font-semibold text-slate-400">Mermas del mes</p>
            <p className="mt-1 text-2xl font-extrabold tabular-nums">{money(l.wasteCents)}</p>
            {l.topWaste.length > 0 && (
              <p className="mt-1 text-sm text-slate-400">
                {l.topWaste.map((w) => `${w.name} ${money(w.valueCents)}`).join(' · ')}
              </p>
            )}
          </div>
          <div className="rounded-2xl bg-slate-900 p-4">
            <p className="text-sm font-semibold text-slate-400">Diferencias de conteo del mes</p>
            <p
              className={`mt-1 text-2xl font-extrabold tabular-nums ${l.countDiffCents < 0 ? 'text-red-300' : ''}`}
            >
              {l.countDiffCents < 0 ? '−' : ''}
              {money(Math.abs(l.countDiffCents))}
            </p>
            <p className="mt-1 text-sm text-slate-400">
              Negativo: faltó mercadería que no se registró.
            </p>
          </div>
        </section>
      )}

      <section className="flex flex-col gap-3 rounded-2xl bg-slate-900 p-5">
        <h2 className="text-xl font-bold">Nuevo conteo</h2>
        <p className="text-slate-400">
          Cuenta lo que hay en bodega y escríbelo. Deja vacío lo que no contaste. Al guardar, el
          sistema queda con lo contado y te muestra la diferencia en dinero.
        </p>
        {ingredients.length === 0 && <p className="text-slate-400">Aún no hay ingredientes.</p>}
        <ul className="divide-y divide-slate-800">
          {ingredients.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-3 py-2">
              <span className="min-w-0 flex-1">
                <b>{i.name}</b>
                <span className="block text-sm text-slate-400">
                  El sistema dice {formatQty(i.stock, i.unit)}
                </span>
              </span>
              <div className="flex w-44 items-center gap-2">
                <TextInput
                  aria-label={`Contado de ${i.name}`}
                  inputMode="decimal"
                  placeholder="—"
                  value={values[i.id] ?? ''}
                  onChange={(e) => setValues((v) => ({ ...v, [i.id]: e.target.value }))}
                />
                <span className="w-14 shrink-0 text-slate-400">
                  {i.unit === 'UNIDAD' ? 'unid.' : UNIT_INFO[i.unit].big}
                </span>
              </div>
            </li>
          ))}
        </ul>
        <Field label="Nota (opcional)">
          {(id) => (
            <TextInput
              id={id}
              placeholder="Cierre del sábado"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
        </Field>
        <button
          type="button"
          className="btn-primary self-start"
          disabled={act.busy || ingredients.length === 0}
          onClick={() => void save()}
        >
          <ClipboardCheck className={ic} aria-hidden /> Guardar conteo
        </button>
        {act.error && <ErrorText>{act.error}</ErrorText>}
      </section>

      {result && <CountResult c={result} />}

      {counts.data && counts.data.length > 0 && (
        <section className="flex flex-col gap-2 rounded-2xl bg-slate-900 p-5">
          <h2 className="text-xl font-bold">Conteos anteriores</h2>
          <ul className="divide-y divide-slate-800">
            {counts.data.map((c) => (
              <li key={c.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  {new Date(c.createdAt).toLocaleString('es-EC')}
                  {c.note ? ` · ${c.note}` : ''}
                  <span className="block text-sm text-slate-400">
                    {c.lines.length} ingredientes · {c.byName}
                  </span>
                </span>
                <span
                  className={`font-bold tabular-nums ${c.totalDiffCents < 0 ? 'text-red-300' : 'text-emerald-300'}`}
                >
                  {c.totalDiffCents < 0 ? '−' : '+'}
                  {money(Math.abs(c.totalDiffCents))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function CountResult({ c }: { c: KitchenCountDto }) {
  const changed = c.lines.filter((l) => Math.abs(l.diff) > 0.0001);
  return (
    <section className="flex flex-col gap-2 rounded-2xl bg-slate-900 p-5 ring-1 ring-brand-500">
      <h2 className="text-xl font-bold">Resultado del conteo</h2>
      {changed.length === 0 ? (
        <p className="text-emerald-300">Todo cuadra con el sistema.</p>
      ) : (
        <ul className="divide-y divide-slate-800">
          {changed.map((l) => (
            <li key={l.ingredientId} className="flex flex-wrap justify-between gap-2 py-2">
              <span>
                <b>{l.name}</b>: {l.diff < 0 ? 'faltan' : 'sobran'}{' '}
                {formatQty(Math.abs(l.diff), l.unit)}
                <span className="block text-sm text-slate-400">
                  Sistema {formatQty(l.expected, l.unit)} · contado {formatQty(l.counted, l.unit)}
                </span>
              </span>
              <span
                className={`font-bold tabular-nums ${l.diffCents < 0 ? 'text-red-300' : 'text-emerald-300'}`}
              >
                {l.diffCents < 0 ? '−' : '+'}
                {money(Math.abs(l.diffCents))}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-lg font-bold">
        Diferencia total: {c.totalDiffCents < 0 ? '−' : '+'}
        {money(Math.abs(c.totalDiffCents))}
      </p>
    </section>
  );
}

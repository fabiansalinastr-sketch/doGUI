import { useMemo, useState } from 'react';
import {
  BellRing,
  ChefHat,
  ClipboardCheck,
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
  MOVEMENT_LABEL,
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

type Tab = 'platos' | 'ingredientes' | 'compras';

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
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={tab === v}
            onClick={() => setTab(v)}
            className={tab === v ? 'btn-primary' : 'btn-secondary'}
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
  const [editing, setEditing] = useState<DishCostDto | null>(null);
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
                onClick={() => setEditing(d)}
              >
                <Pencil className={ic} aria-hidden />{' '}
                {d.costCents === null ? 'Poner receta' : 'Receta'}
              </button>
            </li>
          );
        })}
      </ul>
      {list.length === 0 && <p className="text-slate-400">Aún no tienes platos en el menú.</p>}

      {editing && (
        <RecipeModal
          dish={editing}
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
  ingredients,
  onClose,
  onSaved,
}: {
  dish: DishCostDto;
  ingredients: IngredientDto[];
  onClose(): void;
  onSaved(d: DishCostDto): void;
}) {
  const byId = useMemo(() => new Map(ingredients.map((i) => [i.id, i])), [ingredients]);
  const [lines, setLines] = useState<Line[]>(() =>
    dish.recipe.length
      ? dish.recipe.map((r) => ({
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
      apiFetch<DishCostDto>(`/kitchen/dishes/${dish.dishId}/recipe`, {
        method: 'PUT',
        body: { items },
      }),
    );
    if (r) onSaved(r);
  }

  const pct = dish.netPriceCents > 0 ? (total / dish.netPriceCents) * 100 : 0;
  return (
    <Modal
      open
      title={`Receta: ${dish.name}`}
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
        Cantidades para <b>una porción</b>.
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
          <span>Costo por porción</span>
          <span className="tabular-nums">{money(total)}</span>
        </p>
        <p className="flex justify-between text-slate-400">
          <span>Precio sin IVA</span>
          <span className="tabular-nums">{money(dish.netPriceCents)}</span>
        </p>
        <p className="flex justify-between text-slate-400">
          <span>Costo de comida</span>
          <span className="tabular-nums">{pct.toFixed(1).replace('.', ',')} %</span>
        </p>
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

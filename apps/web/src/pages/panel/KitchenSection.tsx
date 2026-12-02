import { ChevronRight } from 'lucide-react';
import {
  foodCostLevel,
  formatCents,
  type KitchenReportDishDto,
  type KitchenReportDto,
  localDateKey,
  presetRange,
  REPORT_PRESET_LABELS,
  ReportPreset,
} from '@dogui/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { StatTile } from '@/components/charts';
import { ErrorText } from '@/components/ui';
import { useApiGet } from '@/hooks/useApi';

/** Mismo periodo elegido que en Ventas. */
const PRESET_KEY = 'dogui.panel.periodo';

function readPreset(): ReportPreset {
  try {
    const v = localStorage.getItem(PRESET_KEY);
    if (v && (Object.values(ReportPreset) as string[]).includes(v)) return v as ReportPreset;
  } catch {
    /* sin almacenamiento: se usa el valor por defecto */
  }
  return ReportPreset.TREINTA_DIAS;
}

/** Centavos con fracción → «$1,56». */
const money = (c: number) => formatCents(Math.round(c));
const pctText = (n: number) => `${n.toFixed(1).replace('.', ',')} %`;
const LEVEL_TEXT = {
  BIEN: 'text-emerald-300',
  ATENCION: 'text-amber-300',
  ALTO: 'text-red-300',
} as const;

/** Panel del dueño: costo de comida y ganancia del periodo, compras y pérdidas de la cocina. */
export function KitchenSection() {
  const [preset, setPreset] = useState<ReportPreset>(readPreset);
  const range = presetRange(preset, localDateKey(new Date()));
  const { data, error } = useApiGet<KitchenReportDto>(
    `/reports/kitchen?from=${range.from}&to=${range.to}`,
  );

  function choose(p: ReportPreset) {
    setPreset(p);
    try {
      localStorage.setItem(PRESET_KEY, p);
    } catch {
      /* no importa si no se guarda */
    }
  }

  return (
    <section aria-labelledby="cocina-rep" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="cocina-rep" className="text-xl font-bold">
          Cocina del periodo
        </h2>
        <div role="group" aria-label="Periodo" className="flex flex-wrap gap-2">
          {Object.values(ReportPreset).map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={p === preset}
              onClick={() => choose(p)}
              className={`${p === preset ? 'btn-selected' : 'btn-secondary'} px-4 text-base`}
            >
              {REPORT_PRESET_LABELS[p]}
            </button>
          ))}
        </div>
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      {!data ? (
        !error && <p className="text-slate-400">Cargando…</p>
      ) : data.netSalesWithRecipeCents === 0 && data.purchasesCents === 0 ? (
        <Link
          to="/admin/cocina"
          className="flex items-center gap-3 rounded-2xl bg-slate-900 p-5 ring-1 ring-slate-700 hover:ring-brand-500"
        >
          <span className="flex-1">
            <b className="block text-lg">Aún no hay datos de cocina</b>
            <span className="text-slate-400">
              Pon la receta de tus platos más vendidos en Administración → Cocina y aquí verás
              cuánto te cuesta cada venta y cuánto ganas.
            </span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" aria-hidden />
        </Link>
      ) : (
        <KitchenReport data={data} />
      )}
    </section>
  );
}

function KitchenReport({ data: d }: { data: KitchenReportDto }) {
  const level = d.foodCostPct === null ? null : foodCostLevel(d.foodCostPct);
  const losses = d.wasteCents + Math.max(0, -d.countDiffCents);
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          label="Costo de comida"
          value={
            <span className={level ? LEVEL_TEXT[level] : ''}>
              {d.foodCostPct === null ? '—' : pctText(d.foodCostPct)}
            </span>
          }
        >
          <p className="text-sm text-slate-400">
            {money(d.costCents)} de {money(d.netSalesWithRecipeCents)} vendidos
          </p>
        </StatTile>
        <StatTile label="Ganancia sobre ingredientes" value={money(d.grossProfitCents)}>
          <p className="text-sm text-slate-400">Ventas sin IVA menos ingredientes</p>
        </StatTile>
        <StatTile label="Compras" value={money(d.purchasesCents)}>
          <p className="text-sm text-slate-400">Registradas en Cocina</p>
        </StatTile>
        <StatTile
          label="Pérdidas"
          value={<span className={losses > 0 ? 'text-red-300' : ''}>{money(losses)}</span>}
        >
          <p className="text-sm text-slate-400">
            Mermas {money(d.wasteCents)}
            {d.countDiffCents < 0 ? ` · faltantes ${money(-d.countDiffCents)}` : ''}
          </p>
        </StatTile>
      </div>

      {d.coveragePct !== null && d.coveragePct < 100 && (
        <Link
          to="/admin/cocina"
          className="flex items-center gap-3 rounded-2xl bg-amber-500/15 p-4 text-amber-200 ring-1 ring-amber-500/30 hover:ring-amber-400"
        >
          <span className="flex-1">
            El cálculo cubre el <b>{pctText(d.coveragePct)}</b> de tus ventas. Vendiste sin receta:{' '}
            {d.withoutRecipe
              .slice(0, 5)
              .map((x) => x.name)
              .join(', ')}
            {d.withoutRecipe.length > 5 ? ` y ${d.withoutRecipe.length - 5} más` : ''}.
          </span>
          <span className="shrink-0 font-semibold">Poner recetas</span>
          <ChevronRight className="h-5 w-5 shrink-0" aria-hidden />
        </Link>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        <DishTable title="Los que más ganancia dejaron" rows={d.topProfit} />
        <DishTable
          title="Costo más alto"
          subtitle="Revisa precio o porción si pasan de 35 %"
          rows={d.highCost}
        />
      </div>
      <p className="text-sm text-slate-500">
        Estimado con la receta y el precio actual de cada ingrediente, sobre los pedidos cerrados
        del periodo (precios sin IVA, antes de descuentos de la cuenta).
      </p>
    </>
  );
}

function DishTable({
  title,
  subtitle,
  rows,
}: {
  title: string;
  subtitle?: string;
  rows: KitchenReportDishDto[];
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-2xl bg-slate-900 p-4">
      <div>
        <h3 className="font-bold">{title}</h3>
        {subtitle && <p className="text-sm text-slate-400">{subtitle}</p>}
      </div>
      {rows.length === 0 ? (
        <p className="text-slate-400">Sin datos en este periodo.</p>
      ) : (
        <ul className="divide-y divide-slate-800">
          {rows.map((x) => {
            const level = x.foodCostPct === null ? null : foodCostLevel(x.foodCostPct);
            return (
              <li key={x.dishId} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <b className="block truncate">{x.name}</b>
                  <span className="text-sm text-slate-400">
                    {x.quantity} vendidos · costo {money(x.costCents ?? 0)}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <b className="block tabular-nums">{money(x.profitCents ?? 0)}</b>
                  {x.foodCostPct !== null && level && (
                    <span className={`text-sm tabular-nums ${LEVEL_TEXT[level]}`}>
                      {pctText(x.foodCostPct)}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

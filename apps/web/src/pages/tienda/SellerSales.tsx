import {
  formatCents,
  localDateKey,
  presetRange,
  REPORT_PRESET_LABELS,
  ReportPreset,
  type SellerSalesDto,
} from '@dogui/shared';
import { useState } from 'react';
import { BarList } from '@/components/charts';
import { ErrorText } from '@/components/ui';
import { useApiGet } from '@/hooks/useApi';
import { plural } from '../panel/format';

/** Ventas por vendedor del periodo (para comisiones); lo vendido en caja va aparte. */
export function SellerSales() {
  const [preset, setPreset] = useState<ReportPreset>(ReportPreset.SIETE_DIAS);
  const range = presetRange(preset, localDateKey(new Date()));
  const { data, error } = useApiGet<SellerSalesDto>(
    `/reports/sellers?from=${range.from}&to=${range.to}`,
  );
  const hasSellers = data?.rows.some((r) => r.sellerId);
  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-slate-900 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-xl font-bold">Ventas por vendedor</h2>
        {(Object.values(ReportPreset) as ReportPreset[]).map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={p === preset}
            onClick={() => setPreset(p)}
            className={`${p === preset ? 'btn-selected' : 'btn-secondary'} px-3 text-base`}
          >
            {REPORT_PRESET_LABELS[p]}
          </button>
        ))}
      </div>
      <ErrorText>{error}</ErrorText>
      {data && data.rows.length === 0 && (
        <p className="text-slate-400">Sin ventas en este periodo.</p>
      )}
      {data && data.rows.length > 0 && (
        <BarList
          label="Ventas por vendedor"
          rows={data.rows.map((r) => ({
            key: r.sellerId ?? 'caja',
            name: r.name,
            value: r.totalCents,
            valueLabel: formatCents(r.totalCents),
            detail: `${plural(r.sales, 'venta', 'ventas')} · ${plural(r.units, 'prenda', 'prendas')}`,
          }))}
        />
      )}
      {data && !hasSellers && data.rows.length > 0 && (
        <p className="text-sm text-slate-400">
          Crea usuarios con el rol «Vendedor»: arman la venta en su celular y la mandan a caja, y
          aquí ves cuánto vendió cada uno.
        </p>
      )}
    </section>
  );
}

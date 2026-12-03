import { Check } from 'lucide-react';
import { APP_THEMES, type AppTheme, appThemeVars, HEX_COLOR_RE } from '@dogui/shared';
import { type CSSProperties } from 'react';
import { Toggle } from '@/components/ui';

/**
 * Ajustes → Estilo de las pantallas: los estilos del personal (caja, mesero, cocina, tienda,
 * administración) y si los botones usan el color de la marca. Cada muestra se pinta con sus
 * propios tonos, así se ve el resultado antes de guardar.
 */
export function AppThemePicker({
  theme,
  useBrand,
  brandColor,
  onChange,
}: {
  theme: string;
  useBrand: boolean;
  /** Color de la marca elegido en el estilo de la carta (vacío si no hay). */
  brandColor: string;
  onChange(patch: { theme?: string; useBrand?: boolean }): void;
}) {
  const brand = HEX_COLOR_RE.test(brandColor) ? brandColor : null;
  const accent = useBrand ? brand : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {(Object.keys(APP_THEMES) as AppTheme[]).map((key) => {
          const t = APP_THEMES[key];
          const on = theme === key;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={on}
              onClick={() => onChange({ theme: key })}
              className={`flex flex-col gap-2 rounded-2xl p-2 text-left ring-2 transition-colors ${
                on ? 'ring-brand-500' : 'ring-slate-700 hover:ring-slate-500'
              }`}
            >
              {/* Muestra: fondo, tarjeta, texto y botón con los tonos del estilo. */}
              <span
                style={appThemeVars(key, accent) as CSSProperties}
                className="flex h-20 flex-col justify-between rounded-xl bg-slate-950 p-2.5 ring-1 ring-slate-800"
              >
                <span className="flex items-center justify-between rounded-lg bg-slate-900 px-2 py-1.5">
                  <span className="h-1.5 w-10 rounded-full bg-slate-300" />
                  <span className="h-1.5 w-6 rounded-full bg-slate-600" />
                </span>
                <span className="flex items-center justify-between">
                  <span className="h-1.5 w-12 rounded-full bg-slate-500" />
                  <span className="rounded-md bg-brand-700 px-2 py-0.5 text-[10px] font-bold text-white">
                    Cobrar
                  </span>
                </span>
              </span>
              <span className="flex items-center gap-1.5 px-1 font-bold">
                {on && <Check className="h-4 w-4 text-brand-400" aria-hidden />}
                {t.label}
              </span>
              <span className="px-1 text-xs leading-snug text-slate-400">{t.description}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-col gap-2">
        <span className="font-semibold">Color de tu marca en las pantallas</span>
        <Toggle
          label="Usar el color de mi marca en botones y acentos"
          checked={useBrand}
          disabled={!brand}
          onChange={(v) => onChange({ useBrand: v })}
        />
        <p className="text-sm text-slate-400">
          {brand ? (
            <>
              Tu color{' '}
              <span
                className="inline-block h-3 w-3 rounded-full align-middle ring-1 ring-white/20"
                style={{ background: brand }}
              />{' '}
              <span className="font-mono">{brand}</span> se ajusta solo para que los textos se lean
              bien. Si no, se usa el naranja de doGui.
            </>
          ) : (
            'Primero elige el color de tu marca en el estilo de arriba.'
          )}
        </p>
      </div>
    </div>
  );
}

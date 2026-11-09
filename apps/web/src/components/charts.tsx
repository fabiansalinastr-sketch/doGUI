import { ArrowDown, ArrowUp, Equal } from 'lucide-react';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { niceTicks } from '@/lib/chartScale';
import { ic } from '@/lib/icon';

/**
 * Gráficos del panel, en SVG propio (sin librerías): pocos tipos, siempre iguales.
 * Colores en variables CSS (`--viz-*`, ver index.css), validados contra la superficie oscura
 * de las tarjetas (#0f172a). El texto nunca usa el color de la serie.
 */

export interface ColumnDatum {
  key: string;
  /** Etiqueta corta del eje X. */
  label: string;
  value: number;
  /** Encabezado del tooltip y de la tabla (por defecto, `label`). */
  title?: string;
  /** Líneas extra del tooltip. */
  details?: string[];
}

/** Ancho disponible del contenedor (para dibujar a escala 1:1, sin estirar el texto). */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}

/** Columna con esquinas redondeadas (4 px) arriba y base recta sobre el eje. */
function columnPath(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h);
  const b = y + h;
  return `M${x},${b}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${b}Z`;
}

/**
 * Columnas de una sola serie (ventas por día, hora o día de la semana), con tooltip al pasar
 * el mouse o tocar, y la misma información en una tabla desplegable.
 */
export function ColumnChart({
  data,
  label,
  format,
  formatAxis = format,
  height = 200,
  highlightKey,
}: {
  data: ColumnDatum[];
  /** Nombre accesible del gráfico. */
  label: string;
  format(v: number): string;
  formatAxis?(v: number): string;
  height?: number;
  /** Columna destacada (por ejemplo, hoy). */
  highlightKey?: string;
}) {
  const { ref, width } = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const ticks = niceTicks(Math.max(0, ...data.map((d) => d.value)));
  const top = ticks.at(-1)!;

  const padL = 56;
  const padR = 8;
  const padT = 10;
  const padB = 26;
  const plotW = Math.max(0, width - padL - padR);
  const plotH = height - padT - padB;
  const band = data.length ? plotW / data.length : 0;
  const barW = Math.max(2, Math.min(24, band * 0.7));
  const y = (v: number) => padT + plotH * (1 - v / top);
  // Etiquetas del eje X: tantas como quepan (≈ 44 px cada una).
  const every = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotW / 44))));
  const hovered = hover === null ? null : data[hover];

  return (
    <div className="flex flex-col gap-2">
      <div ref={ref} className="relative" style={{ height }}>
        {width > 0 && (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={label}
            className="block select-none"
            onPointerLeave={() => setHover(null)}
          >
            {ticks.map((t) => (
              <g key={t}>
                <line
                  x1={padL}
                  x2={width - padR}
                  y1={y(t)}
                  y2={y(t)}
                  stroke={t === 0 ? 'var(--viz-axis)' : 'var(--viz-grid)'}
                  strokeWidth={1}
                  shapeRendering="crispEdges"
                />
                <text
                  x={padL - 8}
                  y={y(t)}
                  dy="0.32em"
                  textAnchor="end"
                  className="fill-[var(--viz-muted)] text-[11px] tabular-nums"
                >
                  {formatAxis(t)}
                </text>
              </g>
            ))}
            {data.map((d, i) => {
              const cx = padL + band * i + band / 2;
              const h = top > 0 ? (d.value / top) * plotH : 0;
              const active = hover === i;
              const dim = hover !== null && !active;
              return (
                <g key={d.key}>
                  {h > 0 && (
                    <path
                      d={columnPath(cx - barW / 2, padT + plotH - h, barW, h)}
                      fill={d.key === highlightKey ? 'var(--viz-series-2)' : 'var(--viz-series-1)'}
                      opacity={dim ? 0.45 : 1}
                    />
                  )}
                  {i % every === 0 && (
                    <text
                      x={cx}
                      y={height - 8}
                      textAnchor="middle"
                      className="fill-[var(--viz-muted)] text-[11px] tabular-nums"
                    >
                      {d.label}
                    </text>
                  )}
                  {/* Zona sensible: toda la franja, no solo la columna (más fácil de tocar). */}
                  <rect
                    x={padL + band * i}
                    y={padT}
                    width={band}
                    height={plotH}
                    fill="transparent"
                    onPointerEnter={() => setHover(i)}
                    onPointerDown={() => setHover(i)}
                  />
                </g>
              );
            })}
          </svg>
        )}
        {hovered && hover !== null && (
          <Tooltip
            x={padL + band * hover + band / 2}
            y={y(hovered.value)}
            width={width}
            title={hovered.title ?? hovered.label}
            lines={[format(hovered.value), ...(hovered.details ?? [])]}
          />
        )}
      </div>
      <DataTable
        caption={label}
        rows={data.map((d) => [d.title ?? d.label, format(d.value), ...(d.details ?? [])])}
      />
    </div>
  );
}

function Tooltip({
  x,
  y,
  width,
  title,
  lines,
}: {
  x: number;
  y: number;
  width: number;
  title: string;
  lines: string[];
}) {
  const w = 168;
  const left = Math.min(Math.max(x - w / 2, 0), Math.max(0, width - w));
  return (
    <div
      role="status"
      className="pointer-events-none absolute z-10 rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm shadow-lg"
      style={{ left, top: Math.max(0, y - 8), width: w, transform: 'translateY(-100%)' }}
    >
      <p className="font-semibold text-slate-100">{title}</p>
      <p className="tabular-nums text-slate-100">{lines[0]}</p>
      {lines.slice(1).map((l) => (
        <p key={l} className="text-slate-400">
          {l}
        </p>
      ))}
    </div>
  );
}

/** Los mismos datos del gráfico como tabla (accesibilidad y lectura exacta). */
export function DataTable({ caption, rows }: { caption: string; rows: string[][] }) {
  const id = useId();
  if (rows.length === 0) return null;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer select-none text-slate-400 hover:text-slate-200">
        Ver como tabla
      </summary>
      <table aria-labelledby={id} className="mt-2 w-full tabular-nums">
        <caption id={id} className="sr-only">
          {caption}
        </caption>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-slate-800">
              {r.map((c, j) => (
                <td key={j} className={`py-1 ${j === 0 ? 'text-slate-300' : 'text-right'}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

/** Lista con barras horizontales (platos más vendidos, estaciones): nombre, barra y valor. */
export function BarList({
  rows,
  label,
  ranked = true,
}: {
  /** Numerar las filas (ranking). */
  ranked?: boolean;
  label: string;
  rows: { key: string; name: string; value: number; valueLabel: string; detail?: string }[];
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ol aria-label={label} className="flex flex-col gap-3">
      {rows.map((r, i) => (
        <li key={r.key} className="flex flex-col gap-1">
          <div className="flex items-baseline gap-2">
            {ranked && (
              <span className="w-5 shrink-0 text-right text-sm tabular-nums text-slate-500">
                {i + 1}
              </span>
            )}
            <span className="min-w-0 flex-1 truncate font-medium">{r.name}</span>
            <span className="shrink-0 font-semibold tabular-nums">{r.valueLabel}</span>
          </div>
          <div className={`${ranked ? 'ml-7' : ''} flex items-center gap-2`}>
            <div className="h-2 flex-1">
              <div
                className="h-2 rounded-r bg-[var(--viz-series-1)]"
                style={{ width: `${Math.max(1, (r.value / max) * 100)}%` }}
              />
            </div>
            {r.detail && (
              <span className="w-24 shrink-0 text-right text-sm tabular-nums text-slate-400">
                {r.detail}
              </span>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Barra segmentada fina (partes de un total) con su leyenda: nombre, monto y porcentaje. */
export function SegmentedBar({
  parts,
  format,
  label,
}: {
  label: string;
  parts: { key: string; name: string; value: number }[];
  format(v: number): string;
}) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const pct = (v: number) => (total > 0 ? Math.round((v / total) * 100) : 0);
  return (
    <div className="flex flex-col gap-3">
      <div
        role="img"
        aria-label={`${label}: ${parts.map((p) => `${p.name} ${format(p.value)} (${pct(p.value)} %)`).join(', ')}`}
        className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-slate-800"
      >
        {parts.map(
          (p, i) =>
            p.value > 0 && (
              <div
                key={p.key}
                className="h-full first:rounded-l-full last:rounded-r-full"
                style={{ flexGrow: p.value, background: `var(--viz-series-${i + 1})` }}
              />
            ),
        )}
      </div>
      <ul className="flex flex-col gap-1.5 text-sm">
        {parts.map((p, i) => (
          <li key={p.key} className="flex items-center gap-2">
            <span
              aria-hidden
              className="h-2.5 w-2.5 shrink-0 rounded-sm"
              style={{ background: `var(--viz-series-${i + 1})` }}
            />
            <span className="flex-1 text-slate-300">{p.name}</span>
            <span className="tabular-nums text-slate-100">{format(p.value)}</span>
            <span className="w-11 text-right tabular-nums text-slate-400">{pct(p.value)} %</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Variación contra un periodo anterior, con flecha y texto (nunca solo color). */
export function Delta({
  current,
  previous,
  vs,
}: {
  current: number;
  previous: number;
  vs: string;
}) {
  if (previous <= 0) {
    return <p className="text-sm text-slate-400">Sin datos para comparar con {vs}</p>;
  }
  const change = Math.round(((current - previous) / previous) * 100);
  const up = change > 0;
  const flat = change === 0;
  return (
    <p className="text-sm text-slate-400">
      <span
        className={`font-semibold ${flat ? 'text-slate-300' : up ? 'text-[var(--viz-good)]' : 'text-[var(--viz-critical)]'}`}
      >
        {flat ? (
          <Equal className={ic} aria-hidden />
        ) : up ? (
          <ArrowUp className={ic} aria-hidden />
        ) : (
          <ArrowDown className={ic} aria-hidden />
        )}{' '}
        {flat ? 'igual' : `${up ? '+' : '−'}${Math.abs(change)} %`}
      </span>{' '}
      vs. {vs}
    </p>
  );
}

/** Tarjeta de un número: etiqueta, valor y, opcional, una línea de contexto. */
export function StatTile({
  label,
  value,
  children,
}: {
  label: string;
  value: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-2xl bg-slate-900 p-4">
      <p className="text-sm text-slate-400">{label}</p>
      <p className="truncate text-2xl font-bold">{value}</p>
      {children}
    </div>
  );
}

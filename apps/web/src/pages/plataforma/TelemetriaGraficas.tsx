import { RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import {
  useEffect,
  useId,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';

/** Gráficas del monitor de transformador (módulo «telemetria»): zoom, lectura al pasar y tapa. */

const zona = 'America/Guayaquil';
const fechaHora = new Intl.DateTimeFormat('es-EC', {
  dateStyle: 'short',
  timeStyle: 'medium',
  timeZone: zona,
});
const horaCorta = new Intl.DateTimeFormat('es-EC', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: zona,
});
const diaHora = new Intl.DateTimeFormat('es-EC', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: zona,
});

export interface Serie {
  nombre: string;
  color: string;
  valores: (number | null)[];
}
export interface TramoTapa {
  desde: string;
  hasta: string;
  abierta: boolean;
}

type Rango = [number, number];

const MIN_ZOOM = 10 * 60_000;
const COLOR_ABIERTA = '#ef4444';
const COLOR_CERRADA = '#0d9488';

/** Ventana visible dentro de [desde, hasta]; null = todo el período. */
function useZoom(desde: number, hasta: number) {
  const [zoom, setZoom] = useState<Rango | null>(null);
  const total = hasta - desde;
  const [a, b] = zoom ?? [desde, hasta];

  const fijar = (ini: number, fin: number) => {
    const ancho = Math.max(MIN_ZOOM, fin - ini);
    if (ancho >= total) return setZoom(null);
    const centro = (ini + fin) / 2;
    const i = Math.min(Math.max(centro - ancho / 2, desde), hasta - ancho);
    setZoom([i, i + ancho]);
  };

  return {
    a,
    b,
    ampliado: zoom !== null,
    seleccionar: fijar,
    escalar: (f: number) => {
      const c = (a + b) / 2;
      fijar(c - ((b - a) * f) / 2, c + ((b - a) * f) / 2);
    },
    mover: (f: number) => fijar(a + (b - a) * f, b + (b - a) * f),
    reiniciar: () => setZoom(null),
  };
}
type Zoom = ReturnType<typeof useZoom>;

/** Ancho real del contenedor, para que el texto del SVG no se encoja en el teléfono. */
function useAncho() {
  const [ancho, setAncho] = useState(720);
  const [el, ref] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!el) return;
    const medir = () => el.clientWidth && setAncho(el.clientWidth);
    medir();
    const obs = new ResizeObserver(medir);
    obs.observe(el);
    return () => obs.disconnect();
  }, [el]);
  return [ref, ancho] as const;
}

/** Arrastrar para ampliar; pasar o tocar para leer el valor. */
function useGesto(zoom: Zoom, ancho: number, izq: number, der: number) {
  const [cursor, setCursor] = useState<number | null>(null);
  const [inicio, setInicio] = useState<number | null>(null);
  const px = (e: ReactPointerEvent<SVGSVGElement>) =>
    Math.min(Math.max(e.clientX - e.currentTarget.getBoundingClientRect().left, izq), ancho - der);
  const aTiempo = (p: number) => zoom.a + ((p - izq) / (ancho - izq - der)) * (zoom.b - zoom.a);

  return {
    tCursor: cursor === null ? null : aTiempo(cursor),
    cursor,
    seleccion:
      inicio !== null && cursor !== null && Math.abs(cursor - inicio) > 8
        ? { x: Math.min(inicio, cursor), w: Math.abs(cursor - inicio) }
        : null,
    eventos: {
      onPointerDown: (e: ReactPointerEvent<SVGSVGElement>) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setInicio(px(e));
        setCursor(px(e));
      },
      onPointerMove: (e: ReactPointerEvent<SVGSVGElement>) => setCursor(px(e)),
      onPointerUp: (e: ReactPointerEvent<SVGSVGElement>) => {
        const fin = px(e);
        if (inicio !== null && Math.abs(fin - inicio) > 8)
          zoom.seleccionar(aTiempo(Math.min(inicio, fin)), aTiempo(Math.max(inicio, fin)));
        setInicio(null);
      },
      onPointerCancel: () => setInicio(null),
      onPointerLeave: () => {
        if (inicio === null) setCursor(null);
      },
    },
  };
}

function Boton({
  etiqueta,
  onClick,
  disabled,
  children,
}: {
  etiqueta: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="flex h-9 min-w-9 items-center justify-center gap-1 rounded-lg bg-slate-800 px-2 text-sm font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40"
      onClick={onClick}
      disabled={disabled}
      aria-label={etiqueta}
      title={etiqueta}
    >
      {children}
    </button>
  );
}

function Marco({
  titulo,
  unidad,
  leyenda,
  zoom,
  lectura,
  children,
}: {
  titulo: string;
  unidad?: string;
  leyenda?: { nombre: string; color: string }[];
  zoom: Zoom;
  lectura: ReactNode;
  children: ReactNode;
}) {
  return (
    <figure className="min-w-0 rounded-2xl bg-slate-900 p-4">
      <figcaption className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="mr-auto font-bold">
          {titulo} {unidad && <span className="font-normal text-slate-400">({unidad})</span>}
        </span>
        {leyenda?.map((s) => (
          <span key={s.nombre} className="flex items-center gap-1.5 text-sm text-slate-300">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
            {s.nombre}
          </span>
        ))}
        <span className="flex gap-1">
          {zoom.ampliado && (
            <>
              <Boton etiqueta={`${titulo}: ver antes`} onClick={() => zoom.mover(-0.5)}>
                ◀
              </Boton>
              <Boton etiqueta={`${titulo}: ver después`} onClick={() => zoom.mover(0.5)}>
                ▶
              </Boton>
            </>
          )}
          <Boton etiqueta={`${titulo}: acercar`} onClick={() => zoom.escalar(0.5)}>
            <ZoomIn className="h-4 w-4" aria-hidden />
          </Boton>
          <Boton
            etiqueta={`${titulo}: alejar`}
            onClick={() => zoom.escalar(2)}
            disabled={!zoom.ampliado}
          >
            <ZoomOut className="h-4 w-4" aria-hidden />
          </Boton>
          <Boton
            etiqueta={`${titulo}: ver todo`}
            onClick={zoom.reiniciar}
            disabled={!zoom.ampliado}
          >
            <RotateCcw className="h-4 w-4" aria-hidden />
          </Boton>
        </span>
      </figcaption>
      <p className="mb-1 min-h-5 text-sm text-slate-300">{lectura}</p>
      {children}
    </figure>
  );
}

const AYUDA = 'Arrastra sobre la gráfica para acercar. Pasa o toca para leer un momento.';

function EjeTiempo({
  a,
  b,
  x,
  y,
  ancho,
}: {
  a: number;
  b: number;
  x: (t: number) => number;
  y: number;
  ancho: number;
}) {
  const fmt = b - a > 36 * 3600 * 1000 ? diaHora : horaCorta;
  const n = ancho < 480 ? 2 : 4;
  return (
    <>
      {Array.from({ length: n + 1 }, (_, i) => {
        const t = a + ((b - a) * i) / n;
        return (
          <text
            key={i}
            x={x(t)}
            y={y}
            textAnchor={i === 0 ? 'start' : i === n ? 'end' : 'middle'}
            fontSize="11"
            fill="#94a3b8"
          >
            {fmt.format(new Date(t))}
          </text>
        );
      })}
    </>
  );
}

/** Escala «bonita» para el eje vertical: 4 marcas redondas que cubren los datos. */
function escala(min: number, max: number): { lo: number; hi: number; marcas: number[] } {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { lo: 0, hi: 1, marcas: [0, 1] };
  if (max - min < 1e-9) {
    min -= 1;
    max += 1;
  }
  const bruto = (max - min) / 4;
  const pot = 10 ** Math.floor(Math.log10(bruto));
  const f = bruto / pot;
  const paso = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pot;
  const lo = Math.floor(min / paso) * paso;
  const hi = Math.ceil(max / paso) * paso;
  const marcas: number[] = [];
  for (let v = lo; v <= hi + paso / 2; v += paso) marcas.push(Math.round(v * 1e6) / 1e6);
  return { lo, hi, marcas };
}

/**
 * Gráfico de líneas en SVG. El eje horizontal es el tiempo real: si el nodo dejó de transmitir,
 * la línea se corta (hueco) en vez de unir los dos puntos como si no hubiera pasado nada.
 */
export function LineaTiempo({
  titulo,
  unidad,
  tiempos,
  series,
  desde,
  hasta,
  decimales = 1,
}: {
  titulo: string;
  unidad: string;
  tiempos: number[];
  series: Serie[];
  desde: number;
  hasta: number;
  decimales?: number;
}) {
  const H = 220;
  const m = { l: 46, r: 12, t: 8, b: 26 };
  const zoom = useZoom(desde, hasta);
  const [ref, W] = useAncho();
  const gesto = useGesto(zoom, W, m.l, m.r);
  const clip = useId();
  const { a, b } = zoom;

  const hayDatos = series.some((s) => s.valores.some((v) => v !== null));
  // El eje vertical se ajusta a lo que se ve, así el zoom muestra los detalles.
  const visibles = series
    .flatMap((s) => s.valores.filter((_, i) => tiempos[i]! >= a && tiempos[i]! <= b))
    .filter((v): v is number => v !== null);
  const { lo, hi, marcas } = escala(
    visibles.length ? Math.min(...visibles) : 0,
    visibles.length ? Math.max(...visibles) : 1,
  );
  const x = (t: number) => m.l + ((t - a) / Math.max(1, b - a)) * (W - m.l - m.r);
  const y = (v: number) => m.t + (1 - (v - lo) / (hi - lo)) * (H - m.t - m.b);

  // Hueco: más de 5 latidos seguidos sin llegar (o 5 minutos, lo que sea mayor).
  const intervalos = tiempos.slice(1).map((t, i) => t - tiempos[i]!);
  const tipico = intervalos.length
    ? [...intervalos].sort((p, q) => p - q)[Math.floor(intervalos.length / 2)]!
    : 60000;
  const hueco = Math.max(5 * 60000, tipico * 5);

  const trazos = series.map((s) => {
    let d = '';
    let ultimoT = -Infinity;
    s.valores.forEach((v, i) => {
      if (v === null) {
        ultimoT = -Infinity;
        return;
      }
      const t = tiempos[i]!;
      d += `${t - ultimoT > hueco ? 'M' : 'L'}${x(t).toFixed(1)},${y(v).toFixed(1)} `;
      ultimoT = t;
    });
    return d;
  });

  // Lectura: el punto más cercano al cursor.
  let cerca = -1;
  if (gesto.tCursor !== null)
    tiempos.forEach((t, i) => {
      if (cerca < 0 || Math.abs(t - gesto.tCursor!) < Math.abs(tiempos[cerca]! - gesto.tCursor!))
        cerca = i;
    });
  if (cerca >= 0 && Math.abs(tiempos[cerca]! - gesto.tCursor!) > hueco) cerca = -1;

  const lectura =
    cerca >= 0 ? (
      <>
        <strong>{fechaHora.format(new Date(tiempos[cerca]!))}</strong>
        {series.map((s) => (
          <span key={s.nombre} className="ml-3">
            {s.nombre}: <strong>{s.valores[cerca]?.toFixed(decimales) ?? '—'}</strong> {unidad}
          </span>
        ))}
      </>
    ) : gesto.tCursor !== null ? (
      'Sin datos en ese momento.'
    ) : (
      <span className="text-slate-500">{AYUDA}</span>
    );

  return (
    <Marco
      titulo={titulo}
      unidad={unidad}
      leyenda={series.length > 1 ? series : undefined}
      zoom={zoom}
      lectura={lectura}
    >
      <div ref={ref}>
        {!hayDatos ? (
          <p className="py-10 text-center text-slate-500">Sin datos en este período.</p>
        ) : (
          <svg
            width={W}
            height={H}
            className="block cursor-crosshair touch-pan-y select-none"
            role="img"
            aria-label={titulo}
            {...gesto.eventos}
          >
            <clipPath id={clip}>
              <rect x={m.l} y={0} width={Math.max(0, W - m.l - m.r)} height={H - m.b + 4} />
            </clipPath>
            {marcas.map((v) => (
              <g key={v}>
                <line x1={m.l} x2={W - m.r} y1={y(v)} y2={y(v)} stroke="#334155" />
                <text x={m.l - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#94a3b8">
                  {v.toFixed(decimales === 0 ? 0 : Math.abs(v) < 10 ? 1 : 0)}
                </text>
              </g>
            ))}
            <EjeTiempo a={a} b={b} x={x} y={H - 6} ancho={W} />
            <g clipPath={`url(#${clip})`}>
              {trazos.map((d, i) => (
                <path
                  key={series[i]!.nombre}
                  d={d}
                  fill="none"
                  stroke={series[i]!.color}
                  strokeWidth="2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              ))}
            </g>
            {cerca >= 0 && tiempos[cerca]! >= a && tiempos[cerca]! <= b && (
              <>
                <line
                  x1={x(tiempos[cerca]!)}
                  x2={x(tiempos[cerca]!)}
                  y1={m.t}
                  y2={H - m.b}
                  stroke="#94a3b8"
                  strokeDasharray="3 3"
                />
                {series.map((s) => {
                  const v = s.valores[cerca];
                  return v === null || v === undefined ? null : (
                    <circle
                      key={s.nombre}
                      cx={x(tiempos[cerca]!)}
                      cy={y(v)}
                      r="4"
                      fill={s.color}
                      stroke="#0f172a"
                      strokeWidth="2"
                    />
                  );
                })}
              </>
            )}
            {gesto.seleccion && (
              <rect
                x={gesto.seleccion.x}
                y={m.t}
                width={gesto.seleccion.w}
                height={H - m.t - m.b}
                fill="#38bdf8"
                opacity="0.2"
              />
            )}
          </svg>
        )}
      </div>
    </Marco>
  );
}

function duracion(ms: number): string {
  const min = Math.round(ms / 60000);
  if (min < 1) return 'menos de 1 min';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return `${h} h ${min % 60} min`;
}

/** Franja de tiempo: verde alta = cerrada, roja = abierta, rayado = sin dato. */
export function HistorialTapa({
  tramos,
  desde,
  hasta,
}: {
  tramos: TramoTapa[];
  desde: number;
  hasta: number;
}) {
  const H = 110;
  const m = { l: 62, r: 12 };
  const zoom = useZoom(desde, hasta);
  const [ref, W] = useAncho();
  const gesto = useGesto(zoom, W, m.l, m.r);
  const rayado = useId();
  const clip = useId();
  const { a, b } = zoom;
  const x = (t: number) => m.l + ((t - a) / Math.max(1, b - a)) * (W - m.l - m.r);

  const lista = tramos.map((s) => ({
    ...s,
    ini: new Date(s.desde).getTime(),
    fin: new Date(s.hasta).getTime(),
  }));
  const aperturas = lista.filter((s) => s.abierta).reverse();
  const bajo =
    gesto.tCursor === null
      ? undefined
      : lista.find((s) => gesto.tCursor! >= s.ini && gesto.tCursor! <= s.fin);

  const lectura =
    gesto.tCursor === null ? (
      <span className="text-slate-500">{AYUDA}</span>
    ) : (
      <>
        <strong>{fechaHora.format(new Date(gesto.tCursor))}</strong>
        <span className="ml-3">
          {bajo
            ? `${bajo.abierta ? 'ABIERTA' : 'Cerrada'} durante ${duracion(bajo.fin - bajo.ini)}`
            : 'Sin dato'}
        </span>
      </>
    );

  // Los dos estados se distinguen por altura y posición, no solo por color.
  const carril = (abierta: boolean) => (abierta ? 8 : 44);

  return (
    <Marco titulo="Tapa de la caja: historial" zoom={zoom} lectura={lectura}>
      <div ref={ref}>
        <svg
          width={W}
          height={H}
          className="block cursor-crosshair touch-pan-y select-none"
          role="img"
          aria-label={`Historial de la tapa: ${aperturas.length} aperturas en el período`}
          {...gesto.eventos}
        >
          <defs>
            <pattern
              id={rayado}
              width="8"
              height="8"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <line x1="0" y1="0" x2="0" y2="8" stroke="#334155" strokeWidth="3" />
            </pattern>
            <clipPath id={clip}>
              <rect x={m.l} y={0} width={Math.max(0, W - m.l - m.r)} height={H} />
            </clipPath>
          </defs>
          <rect
            x={m.l}
            y={8}
            width={Math.max(0, W - m.l - m.r)}
            height={68}
            fill={`url(#${rayado})`}
          />
          <text x={m.l - 8} y={28} textAnchor="end" fontSize="11" fill="#cbd5e1">
            Abierta
          </text>
          <text x={m.l - 8} y={64} textAnchor="end" fontSize="11" fill="#cbd5e1">
            Cerrada
          </text>
          <g clipPath={`url(#${clip})`}>
            {lista
              .filter((s) => s.fin >= a && s.ini <= b)
              .map((s) => (
                <rect
                  key={s.desde}
                  x={x(s.ini)}
                  y={carril(s.abierta)}
                  width={Math.max(3, x(s.fin) - x(s.ini))}
                  height={32}
                  rx={3}
                  fill={s.abierta ? COLOR_ABIERTA : COLOR_CERRADA}
                />
              ))}
          </g>
          <EjeTiempo a={a} b={b} x={x} y={H - 8} ancho={W} />
          {gesto.cursor !== null && (
            <line
              x1={gesto.cursor}
              x2={gesto.cursor}
              y1={4}
              y2={80}
              stroke="#e2e8f0"
              strokeDasharray="3 3"
            />
          )}
          {gesto.seleccion && (
            <rect
              x={gesto.seleccion.x}
              y={8}
              width={gesto.seleccion.w}
              height={68}
              fill="#38bdf8"
              opacity="0.25"
            />
          )}
        </svg>
      </div>

      {aperturas.length === 0 ? (
        <p className="mt-2 text-sm text-slate-400">
          {tramos.length === 0
            ? 'Todavía no hay datos de la tapa en este período.'
            : 'La tapa no se abrió en este período.'}
        </p>
      ) : (
        <div className="mt-2 max-h-52 overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-slate-400">
              <tr>
                <th className="py-1 pr-3 font-medium">Se abrió</th>
                <th className="py-1 pr-3 font-medium">Duración</th>
                <th className="py-1 font-medium">
                  <span className="sr-only">Acción</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {aperturas.slice(0, 30).map((s) => (
                <tr key={s.desde} className="border-t border-slate-800">
                  <td className="py-1.5 pr-3">{fechaHora.format(new Date(s.ini))}</td>
                  <td className="py-1.5 pr-3">{duracion(s.fin - s.ini)}</td>
                  <td className="py-1.5 text-right">
                    <button
                      type="button"
                      className="font-semibold text-sky-400 hover:underline"
                      onClick={() => zoom.seleccionar(s.ini - MIN_ZOOM / 2, s.fin + MIN_ZOOM / 2)}
                    >
                      Ver
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Marco>
  );
}

export interface Movimiento {
  t: string;
  tipo: 'GOLPE' | 'MOVIMIENTO' | 'GOLPE_MOVIMIENTO';
}

// Cada tipo tiene su carril y su forma: no depende solo del color.
const CARRILES = [
  { tipo: 'GOLPE', nombre: 'Golpe', color: '#fb923c' },
  { tipo: 'MOVIMIENTO', nombre: 'Movimiento', color: '#38bdf8' },
  { tipo: 'GOLPE_MOVIMIENTO', nombre: 'Ambos', color: '#ef4444' },
] as const;

function Marca({ tipo, x, y }: { tipo: Movimiento['tipo']; x: number; y: number }) {
  const i = CARRILES.findIndex((c) => c.tipo === tipo);
  const fill = CARRILES[i]!.color;
  if (i === 0) return <circle cx={x} cy={y} r="7" fill={fill} stroke="#0f172a" strokeWidth="2" />;
  const puntos =
    i === 1
      ? `${x},${y - 8} ${x + 8},${y} ${x},${y + 8} ${x - 8},${y}`
      : `${x},${y - 9} ${x + 9},${y + 7} ${x - 9},${y + 7}`;
  return <polygon points={puntos} fill={fill} stroke="#0f172a" strokeWidth="2" />;
}

/** Cuándo hubo golpes o movimientos, según lo que detectó el acelerómetro del nodo. */
export function HistorialMovimiento({
  movimientos,
  desde,
  hasta,
}: {
  movimientos: Movimiento[];
  desde: number;
  hasta: number;
}) {
  const H = 130;
  const m = { l: 82, r: 12 };
  const zoom = useZoom(desde, hasta);
  const [ref, W] = useAncho();
  const gesto = useGesto(zoom, W, m.l, m.r);
  const { a, b } = zoom;
  const x = (t: number) => m.l + ((t - a) / Math.max(1, b - a)) * (W - m.l - m.r);
  const yDe = (tipo: Movimiento['tipo']) => 18 + CARRILES.findIndex((c) => c.tipo === tipo) * 32;

  const lista = movimientos.map((v) => ({ ...v, ms: new Date(v.t).getTime() }));
  const nombre = (tipo: Movimiento['tipo']) => CARRILES.find((c) => c.tipo === tipo)!.nombre;
  // Solo se lee una marca si el cursor está a menos de 12 px de ella.
  const cerca =
    gesto.cursor === null
      ? undefined
      : lista
          .filter((v) => Math.abs(x(v.ms) - gesto.cursor!) <= 12)
          .sort((p, q) => Math.abs(x(p.ms) - gesto.cursor!) - Math.abs(x(q.ms) - gesto.cursor!))[0];

  const lectura =
    gesto.tCursor === null ? (
      <span className="text-slate-500">{AYUDA}</span>
    ) : (
      <>
        <strong>{fechaHora.format(new Date(cerca?.ms ?? gesto.tCursor))}</strong>
        <span className="ml-3">{cerca ? nombre(cerca.tipo) : 'Sin movimiento'}</span>
      </>
    );

  return (
    <Marco titulo="Golpes y movimiento" zoom={zoom} lectura={lectura}>
      <div ref={ref}>
        <svg
          width={W}
          height={H}
          className="block cursor-crosshair touch-pan-y select-none"
          role="img"
          aria-label={`Golpes y movimientos: ${lista.length} en el período`}
          {...gesto.eventos}
        >
          {CARRILES.map((c) => (
            <g key={c.tipo}>
              <line x1={m.l} x2={W - m.r} y1={yDe(c.tipo)} y2={yDe(c.tipo)} stroke="#334155" />
              <text x={m.l - 12} y={yDe(c.tipo) + 4} textAnchor="end" fontSize="11" fill="#cbd5e1">
                {c.nombre}
              </text>
            </g>
          ))}
          <EjeTiempo a={a} b={b} x={x} y={H - 8} ancho={W} />
          {gesto.cursor !== null && (
            <line
              x1={gesto.cursor}
              x2={gesto.cursor}
              y1={6}
              y2={94}
              stroke="#94a3b8"
              strokeDasharray="3 3"
            />
          )}
          {lista
            .filter((v) => v.ms >= a && v.ms <= b)
            .map((v) => (
              <Marca key={`${v.t}-${v.tipo}`} tipo={v.tipo} x={x(v.ms)} y={yDe(v.tipo)} />
            ))}
          {gesto.seleccion && (
            <rect
              x={gesto.seleccion.x}
              y={6}
              width={gesto.seleccion.w}
              height={88}
              fill="#38bdf8"
              opacity="0.2"
            />
          )}
        </svg>
      </div>
      <p className="mt-2 text-sm text-slate-400">
        {lista.length === 0
          ? 'No se detectaron golpes ni movimientos en este período.'
          : CARRILES.map(
              (c) => `${c.nombre}: ${lista.filter((v) => v.tipo === c.tipo).length}`,
            ).join(' · ')}
      </p>
    </Marco>
  );
}

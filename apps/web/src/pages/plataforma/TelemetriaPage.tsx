import {
  ArrowLeft,
  BatteryWarning,
  DoorClosed,
  DoorOpen,
  Radio,
  Thermometer,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { ErrorText, Select } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { errorMessage } from '@/hooks/useApi';
import { platformFetch, readPlatformSession } from './platformApi';

/**
 * Monitor de transformador. Página aislada (módulo «telemetria»): ver docs/telemetria.md para
 * quitarla. Solo la ve el administrador de la plataforma.
 */

interface Ultima {
  t: string;
  evento: string;
  tempC: number | null;
  corrienteL1: number | null;
  corrienteL2: number | null;
  rssi: number | null;
  snr: number | null;
  conBateria: boolean;
  /** true = tapa abierta, false = cerrada, null = el nodo no lo informa. */
  tapaAbierta: boolean | null;
  paquetes: number | null;
}
interface Punto {
  t: string;
  tempC: number | null;
  corrienteL1: number | null;
  corrienteL2: number | null;
  rssi: number | null;
}
interface Evento {
  t: string;
  evento: string;
  tempC: number | null;
  corrienteL1: number | null;
  corrienteL2: number | null;
  conBateria: boolean;
}
interface Resumen {
  dispositivos: string[];
  dispositivo: string | null;
  horas: number;
  ultima: Ultima | null;
  puntos: Punto[];
  eventos: Evento[];
}

const PERIODOS: [number, string][] = [
  [6, 'Últimas 6 horas'],
  [24, 'Últimas 24 horas'],
  [24 * 7, 'Últimos 7 días'],
  [24 * 30, 'Últimos 30 días'],
];

const NOMBRE_EVENTO: Record<string, string> = {
  OK: 'Latido',
  ARMADO: 'Sistema armado',
  GOLPE: 'Golpe',
  MOVIMIENTO: 'Movimiento',
  GOLPE_MOVIMIENTO: 'Golpe y movimiento',
  TAPA_ABIERTA: 'Caja abierta',
  SIN_CORRIENTE: 'Sin corriente',
  CORTE_ENERGIA: 'Corte de energía',
  ENERGIA_RESTAURADA: 'Volvió la energía',
  TEMP_ALTA: 'Temperatura alta',
};
const nombreEvento = (e: string) => NOMBRE_EVENTO[e] ?? (e.startsWith('FALLA') ? `Falla: ${e}` : e);

const fechaHora = new Intl.DateTimeFormat('es-EC', {
  dateStyle: 'short',
  timeStyle: 'medium',
  timeZone: 'America/Guayaquil',
});
const horaCorta = new Intl.DateTimeFormat('es-EC', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Guayaquil',
});
const diaHora = new Intl.DateTimeFormat('es-EC', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Guayaquil',
});

function hace(iso: string, ahora: number): string {
  const s = Math.max(0, Math.round((ahora - new Date(iso).getTime()) / 1000));
  if (s < 90) return `hace ${s} s`;
  if (s < 5400) return `hace ${Math.round(s / 60)} min`;
  if (s < 172800) return `hace ${Math.round(s / 3600)} h`;
  return `hace ${Math.round(s / 86400)} días`;
}

const num = (v: number | null, d = 1) => (v === null ? '—' : v.toFixed(d));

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

interface Serie {
  nombre: string;
  color: string;
  valores: (number | null)[];
}

/**
 * Gráfico de líneas en SVG. El eje horizontal es el tiempo real: si el nodo dejó de transmitir,
 * la línea se corta (hueco) en vez de unir los dos puntos como si no hubiera pasado nada.
 */
function LineaTiempo({
  titulo,
  unidad,
  puntos,
  series,
  desde,
  hasta,
  decimales = 1,
}: {
  titulo: string;
  unidad: string;
  puntos: Punto[];
  series: Serie[];
  desde: number;
  hasta: number;
  decimales?: number;
}) {
  const W = 720;
  const H = 220;
  const m = { l: 46, r: 12, t: 12, b: 26 };
  const tiempos = puntos.map((p) => new Date(p.t).getTime());

  const todos = series.flatMap((s) => s.valores).filter((v): v is number => v !== null);
  const { lo, hi, marcas } = escala(
    todos.length ? Math.min(...todos) : 0,
    todos.length ? Math.max(...todos) : 1,
  );
  const x = (t: number) => m.l + ((t - desde) / Math.max(1, hasta - desde)) * (W - m.l - m.r);
  const y = (v: number) => m.t + (1 - (v - lo) / (hi - lo)) * (H - m.t - m.b);

  // Hueco: más de 5 latidos seguidos sin llegar (o 5 minutos, lo que sea mayor).
  const intervalos = tiempos.slice(1).map((t, i) => t - tiempos[i]!);
  const tipico = intervalos.length
    ? [...intervalos].sort((a, b) => a - b)[Math.floor(intervalos.length / 2)]!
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

  const rango = hasta - desde;
  const fmtX = rango > 36 * 3600 * 1000 ? diaHora : horaCorta;
  const ticksX = [0, 0.25, 0.5, 0.75, 1].map((f) => desde + f * rango);

  return (
    <figure className="min-w-0 rounded-2xl bg-slate-900 p-4">
      <figcaption className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="mr-auto font-bold">
          {titulo} <span className="font-normal text-slate-400">({unidad})</span>
        </span>
        {series.length > 1 &&
          series.map((s) => (
            <span key={s.nombre} className="flex items-center gap-1.5 text-sm text-slate-300">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
              {s.nombre}
            </span>
          ))}
      </figcaption>
      {todos.length === 0 ? (
        <p className="py-10 text-center text-slate-500">Sin datos en este período.</p>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={titulo}>
          {marcas.map((v) => (
            <g key={v}>
              <line x1={m.l} x2={W - m.r} y1={y(v)} y2={y(v)} stroke="#334155" strokeWidth="1" />
              <text x={m.l - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#94a3b8">
                {v.toFixed(decimales === 0 ? 0 : Math.abs(v) < 10 ? 1 : 0)}
              </text>
            </g>
          ))}
          {ticksX.map((t) => (
            <text key={t} x={x(t)} y={H - 6} textAnchor="middle" fontSize="11" fill="#94a3b8">
              {fmtX.format(new Date(t))}
            </text>
          ))}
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
        </svg>
      )}
    </figure>
  );
}

function Dato({
  icono: Icono,
  etiqueta,
  valor,
  nota,
  alerta,
}: {
  icono: typeof Zap;
  etiqueta: string;
  valor: string;
  nota?: string;
  alerta?: boolean;
}) {
  return (
    <div
      className={`rounded-2xl p-4 ${alerta ? 'bg-red-500/15 ring-2 ring-red-500' : 'bg-slate-900'}`}
    >
      <div className="flex items-center gap-2 text-sm text-slate-400">
        <Icono className="h-4 w-4" aria-hidden /> {etiqueta}
      </div>
      <div className="mt-1 text-2xl font-extrabold">{valor}</div>
      {nota && <div className="text-sm text-slate-400">{nota}</div>}
    </div>
  );
}

export function TelemetriaPage() {
  const session = readPlatformSession();
  const [horas, setHoras] = useState(24);
  const [dispositivo, setDispositivo] = useState<string | undefined>(undefined);
  const [data, setData] = useState<Resumen | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ahora, setAhora] = useState(() => Date.now());
  const [sinSesion, setSinSesion] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const q = new URLSearchParams({ horas: String(horas) });
      if (dispositivo) q.set('dispositivo', dispositivo);
      setData(await platformFetch<Resumen>(`/telemetria?${q.toString()}`));
      setAhora(Date.now());
      setError(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setSinSesion(true);
      else setError(errorMessage(e));
    }
  }, [horas, dispositivo]);

  useEffect(() => {
    void cargar();
    const id = window.setInterval(() => void cargar(), 60_000);
    return () => window.clearInterval(id);
  }, [cargar]);

  const u = data?.ultima ?? null;
  const edadMs = u ? ahora - new Date(u.t).getTime() : null;
  // El nodo manda un latido por minuto: más de 5 minutos callado es una falla.
  const sinSenal = edadMs !== null && edadMs > 5 * 60_000;

  const series = useMemo(() => {
    const p = data?.puntos ?? [];
    return {
      temp: [{ nombre: 'Temperatura', color: '#fb923c', valores: p.map((x) => x.tempC) }],
      corriente: [
        { nombre: 'L1', color: '#38bdf8', valores: p.map((x) => x.corrienteL1) },
        { nombre: 'L2', color: '#a78bfa', valores: p.map((x) => x.corrienteL2) },
      ],
      rssi: [{ nombre: 'RSSI', color: '#4ade80', valores: p.map((x) => x.rssi) }],
    };
  }, [data]);

  if (!session || sinSesion)
    return <Navigate to="/plataforma/login" replace state={{ volver: '/plataforma/trafo' }} />;

  const hasta = ahora;
  const desde = ahora - horas * 3600 * 1000;
  const puntos = data?.puntos ?? [];

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link
          to="/plataforma"
          className="btn-secondary flex items-center gap-2 px-3 py-2 text-base"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden /> Plataforma
        </Link>
        <h1 className="mr-auto text-2xl font-bold">Monitor del trafo</h1>
        {data && data.dispositivos.length > 1 && (
          <Select
            value={data.dispositivo ?? ''}
            onChange={(e) => setDispositivo(e.target.value)}
            className="w-auto"
            style={{ width: 'auto' }}
            aria-label="Equipo"
          >
            {data.dispositivos.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </Select>
        )}
        <Select
          value={horas}
          onChange={(e) => setHoras(Number(e.target.value))}
          className="w-auto"
          style={{ width: 'auto' }}
          aria-label="Período"
        >
          {PERIODOS.map(([h, l]) => (
            <option key={h} value={h}>
              {l}
            </option>
          ))}
        </Select>
      </div>

      <ErrorText>{error}</ErrorText>

      {data && !u && (
        <p className="rounded-2xl bg-slate-900 p-6 text-center text-slate-400">
          Todavía no llegó ninguna lectura. Revisa que el receptor tenga internet y la misma clave
          (TELEMETRIA_KEY) que el servidor.
        </p>
      )}

      {u && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
            <Dato
              icono={Radio}
              etiqueta="Último dato"
              valor={hace(u.t, ahora)}
              nota={sinSenal ? 'SIN SEÑAL DEL TRAFO' : `${fechaHora.format(new Date(u.t))}`}
              alerta={sinSenal}
            />
            <Dato
              icono={Thermometer}
              etiqueta="Temperatura"
              valor={u.tempC === null ? 'Sin sensor' : `${num(u.tempC)} °C`}
              alerta={u.tempC !== null && u.tempC > 80}
            />
            <Dato
              icono={Zap}
              etiqueta="Corriente L1 / L2"
              valor={`${num(u.corrienteL1)} / ${num(u.corrienteL2)} A`}
            />
            <Dato
              icono={BatteryWarning}
              etiqueta="Energía"
              valor={u.conBateria ? 'Con batería' : 'Con red'}
              nota={`Señal ${num(u.rssi, 0)} dBm · ${u.paquetes ?? '—'} paquetes`}
              alerta={u.conBateria}
            />
            <Dato
              icono={u.tapaAbierta ? DoorOpen : DoorClosed}
              etiqueta="Tapa de la caja"
              valor={u.tapaAbierta === null ? 'Sin dato' : u.tapaAbierta ? 'ABIERTA' : 'Cerrada'}
              nota={
                u.tapaAbierta === null
                  ? 'El nodo aún no informa su estado'
                  : `Según el último dato, ${hace(u.t, ahora)}`
              }
              alerta={u.tapaAbierta === true}
            />
          </div>

          <LineaTiempo
            titulo="Temperatura"
            unidad="°C"
            puntos={puntos}
            series={series.temp}
            desde={desde}
            hasta={hasta}
          />
          <LineaTiempo
            titulo="Corriente"
            unidad="A"
            puntos={puntos}
            series={series.corriente}
            desde={desde}
            hasta={hasta}
          />
          <LineaTiempo
            titulo="Señal LoRa"
            unidad="dBm"
            puntos={puntos}
            series={series.rssi}
            desde={desde}
            hasta={hasta}
            decimales={0}
          />

          <section className="min-w-0 rounded-2xl bg-slate-900 p-4" aria-labelledby="eventos-trafo">
            <h2 id="eventos-trafo" className="mb-2 font-bold">
              Eventos y alertas
            </h2>
            {data && data.eventos.length === 0 ? (
              <p className="text-slate-400">Sin eventos en este período.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-slate-400">
                    <tr>
                      <th className="py-1 pr-3 font-medium">Cuándo</th>
                      <th className="py-1 pr-3 font-medium">Evento</th>
                      <th className="py-1 pr-3 font-medium">Temp.</th>
                      <th className="py-1 pr-3 font-medium">L1 / L2</th>
                      <th className="py-1 font-medium">Energía</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data?.eventos.map((e) => (
                      <tr key={`${e.t}-${e.evento}`} className="border-t border-slate-800">
                        <td className="py-1.5 pr-3 whitespace-nowrap">
                          {fechaHora.format(new Date(e.t))}
                        </td>
                        <td className="py-1.5 pr-3 font-semibold">{nombreEvento(e.evento)}</td>
                        <td className="py-1.5 pr-3">
                          {e.tempC === null ? '—' : `${num(e.tempC)} °C`}
                        </td>
                        <td className="py-1.5 pr-3">
                          {num(e.corrienteL1)} / {num(e.corrienteL2)} A
                        </td>
                        <td className="py-1.5">{e.conBateria ? 'Con batería' : 'Con red'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}

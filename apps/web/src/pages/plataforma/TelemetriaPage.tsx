import {
  ArrowLeft,
  BatteryWarning,
  DoorClosed,
  DoorOpen,
  Gauge,
  Radio,
  Sigma,
  Thermometer,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { ErrorText, Select } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { errorMessage } from '@/hooks/useApi';
import { platformFetch, readPlatformSession } from './platformApi';
import {
  HistorialMovimiento,
  HistorialTapa,
  LineaTiempo,
  type Movimiento,
  type TramoTapa,
} from './TelemetriaGraficas';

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
  /** Ausentes o null si el nodo aún no mide voltaje. */
  voltaje?: number | null;
  potenciaW?: number | null;
  energiaKwh?: number | null;
}
interface Punto {
  t: string;
  tempC: number | null;
  corrienteL1: number | null;
  corrienteL2: number | null;
  rssi: number | null;
  voltaje?: number | null;
  potenciaW?: number | null;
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
  /** Ausente si el servidor es anterior a la gráfica de la tapa. */
  tapa?: TramoTapa[];
  movimientos?: Movimiento[];
  consumo?: { totalKwh: number | null; porDia: { dia: string; kwh: number }[] };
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

function hace(iso: string, ahora: number): string {
  const s = Math.max(0, Math.round((ahora - new Date(iso).getTime()) / 1000));
  if (s < 90) return `hace ${s} s`;
  if (s < 5400) return `hace ${Math.round(s / 60)} min`;
  if (s < 172800) return `hace ${Math.round(s / 3600)} h`;
  return `hace ${Math.round(s / 86400)} días`;
}

const num = (v: number | null, d = 1) => (v === null ? '—' : v.toFixed(d));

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
      voltaje: [{ nombre: 'Voltaje', color: '#facc15', valores: p.map((x) => x.voltaje ?? null) }],
      potencia: [
        {
          nombre: 'Potencia',
          color: '#f472b6',
          valores: p.map((x) => ((x.potenciaW ?? null) === null ? null : x.potenciaW! / 1000)),
        },
      ],
    };
  }, [data]);

  if (!session || sinSesion)
    return <Navigate to="/plataforma/login" replace state={{ volver: '/plataforma/trafo' }} />;

  const voltaje = u?.voltaje ?? null;
  const potenciaW = u?.potenciaW ?? null;
  const consumo = data?.consumo;
  const mideEnergia = voltaje !== null || (consumo?.totalKwh ?? null) !== null;
  // Potencia aparente (V × I) y factor de potencia, calculados con el último dato.
  // Más de 180 V es la medida entre las dos fases: cada línea trabaja contra el neutro con la mitad.
  const porLinea = voltaje !== null && voltaje > 180 ? voltaje / 2 : voltaje;
  const va = porLinea === null ? null : porLinea * ((u?.corrienteL1 ?? 0) + (u?.corrienteL2 ?? 0));
  const factor = va && potenciaW !== null ? Math.min(1, potenciaW / va) : null;

  const hasta = ahora;
  const desde = ahora - horas * 3600 * 1000;
  const tiempos = (data?.puntos ?? []).map((p) => new Date(p.t).getTime());
  // Cambiar de período o de equipo reinicia el zoom.
  const vista = `${data?.dispositivo}-${horas}`;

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
              etiqueta="Alimentación"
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

          {mideEnergia && (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Dato
                icono={Gauge}
                etiqueta="Voltaje"
                valor={voltaje === null ? '—' : `${num(voltaje)} V`}
              />
              <Dato
                icono={Zap}
                etiqueta="Potencia"
                valor={potenciaW === null ? '—' : `${num(potenciaW / 1000, 2)} kW`}
                nota={
                  va === null
                    ? undefined
                    : `${num(va / 1000, 2)} kVA · FP ${factor === null ? '—' : num(factor, 2)}`
                }
              />
              <Dato
                icono={Sigma}
                etiqueta="Consumo del período"
                valor={
                  (consumo?.totalKwh ?? null) === null ? '—' : `${num(consumo!.totalKwh, 2)} kWh`
                }
              />
              <Dato
                icono={Sigma}
                etiqueta="Contador del nodo"
                valor={(u.energiaKwh ?? null) === null ? '—' : `${num(u.energiaKwh!, 2)} kWh`}
                nota="Acumulado, referencial"
              />
            </div>
          )}

          <HistorialMovimiento
            key={`mov-${vista}`}
            movimientos={data?.movimientos ?? []}
            desde={desde}
            hasta={hasta}
          />
          <HistorialTapa
            key={`tapa-${vista}`}
            tramos={data?.tapa ?? []}
            desde={desde}
            hasta={hasta}
          />
          <LineaTiempo
            key={`temp-${vista}`}
            titulo="Temperatura"
            unidad="°C"
            tiempos={tiempos}
            series={series.temp}
            desde={desde}
            hasta={hasta}
          />
          <LineaTiempo
            key={`corriente-${vista}`}
            titulo="Corriente"
            unidad="A"
            tiempos={tiempos}
            series={series.corriente}
            desde={desde}
            hasta={hasta}
          />
          {mideEnergia && (
            <>
              <LineaTiempo
                key={`voltaje-${vista}`}
                titulo="Voltaje"
                unidad="V"
                tiempos={tiempos}
                series={series.voltaje}
                desde={desde}
                hasta={hasta}
              />
              <LineaTiempo
                key={`potencia-${vista}`}
                titulo="Potencia activa"
                unidad="kW"
                tiempos={tiempos}
                series={series.potencia}
                desde={desde}
                hasta={hasta}
                decimales={2}
              />
              {consumo && consumo.porDia.length > 0 && (
                <section className="rounded-2xl bg-slate-900 p-4" aria-labelledby="consumo-dia">
                  <h2 id="consumo-dia" className="mb-2 font-bold">
                    Consumo por día (kWh)
                  </h2>
                  <table className="w-full text-left text-sm">
                    <tbody>
                      {[...consumo.porDia].reverse().map((d) => (
                        <tr key={d.dia} className="border-t border-slate-800">
                          <td className="py-1.5 pr-3">{d.dia}</td>
                          <td className="py-1.5 text-right font-semibold">{num(d.kwh, 2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              )}
            </>
          )}
          <LineaTiempo
            key={`rssi-${vista}`}
            titulo="Señal LoRa"
            unidad="dBm"
            tiempos={tiempos}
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

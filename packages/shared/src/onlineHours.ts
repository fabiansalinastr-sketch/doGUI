/**
 * Horario de los pedidos online (tienda y restaurante): días y horas en que se reciben, pausa
 * temporal («estamos llenos») y tiempo estimado de entrega.
 */

export interface DayHours {
  /** «HH:MM» en la hora del negocio. Si cierra antes de abrir, cierra al día siguiente. */
  open: string;
  close: string;
}

/** Siete días, domingo = 0 … sábado = 6 (como Date.getDay). null = no atiende ese día. */
export type WeekHours = (DayHours | null)[];

export const DAY_NAMES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
/** Orden para mostrar en pantalla: de lunes a domingo. */
export const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Horario válido: 7 días, cada uno null o con horas «HH:MM» distintas. */
export function validWeekHours(v: unknown): v is WeekHours {
  return (
    Array.isArray(v) &&
    v.length === 7 &&
    v.every(
      (d) =>
        d === null ||
        (typeof d === 'object' &&
          typeof (d as DayHours).open === 'string' &&
          typeof (d as DayHours).close === 'string' &&
          HHMM.test((d as DayHours).open) &&
          HHMM.test((d as DayHours).close) &&
          (d as DayHours).open !== (d as DayHours).close),
    )
  );
}

/** Día de la semana y minuto del día en la zona horaria del negocio. */
export function localClock(now: Date, timeZone: string): { day: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { day, minute: Number(get('hour')) * 60 + Number(get('minute')) };
}

export type ClosedReason = 'PAUSA' | 'HORARIO';

export interface OnlineStatus {
  open: boolean;
  reason: ClosedReason | null;
  /** «hoy a las 18:00», «mañana a las 11:00», «el lunes a las 11:00» o null si no hay horario. */
  opensAt: string | null;
}

/** ¿Está abierto ahora el día `day` (o el anterior si su horario pasa la medianoche)? */
function inHours(hours: WeekHours, day: number, minute: number): boolean {
  const today = hours[day];
  if (today) {
    const o = minutesOf(today.open);
    const c = minutesOf(today.close);
    if (c > o ? minute >= o && minute < c : minute >= o) return true;
  }
  const prev = hours[(day + 6) % 7];
  if (prev) {
    const o = minutesOf(prev.open);
    const c = minutesOf(prev.close);
    if (c < o && minute < c) return true;
  }
  return false;
}

/** Cuándo vuelve a abrir (dentro de la próxima semana). */
function nextOpening(hours: WeekHours, day: number, minute: number): string | null {
  for (let k = 0; k < 8; k++) {
    const d = (day + k) % 7;
    const h = hours[d];
    if (!h) continue;
    const o = minutesOf(h.open);
    if (k === 0 && o <= minute) continue;
    const when = k === 0 ? 'hoy' : k === 1 ? 'mañana' : `el ${DAY_NAMES[d]}`;
    return `${when} a las ${h.open}`;
  }
  return null;
}

/**
 * Estado de los pedidos online: la pausa manda; si no hay horario configurado, siempre abierto.
 */
export function onlineStatus(
  hours: WeekHours | null,
  pausedUntil: Date | null,
  now: Date,
  timeZone: string,
): OnlineStatus {
  if (pausedUntil && pausedUntil.getTime() > now.getTime()) {
    const { day, minute } = localClock(pausedUntil, timeZone);
    const here = localClock(now, timeZone);
    const hh = `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
    // Una pausa «hasta nuevo aviso» se guarda muy lejos: no se promete una hora.
    const far = pausedUntil.getTime() - now.getTime() > 2 * 24 * 3600_000;
    return {
      open: false,
      reason: 'PAUSA',
      opensAt: far ? null : `${day === here.day ? 'hoy' : 'mañana'} a las ${hh}`,
    };
  }
  if (!hours) return { open: true, reason: null, opensAt: null };
  const { day, minute } = localClock(now, timeZone);
  if (inHours(hours, day, minute)) return { open: true, reason: null, opensAt: null };
  return { open: false, reason: 'HORARIO', opensAt: nextOpening(hours, day, minute) };
}

/** Texto del tiempo estimado: «35–45 min», «40 min» o null. */
export function etaLabel(min: number | null, max: number | null): string | null {
  if (!min && !max) return null;
  if (min && max && max > min) return `${min}–${max} min`;
  return `${max || min} min`;
}

/** Opciones de pausa rápida para el personal (minutos; null = hasta que la reanuden). */
export const PAUSE_OPTIONS: { label: string; minutes: number | null }[] = [
  { label: '30 minutos', minutes: 30 },
  { label: '1 hora', minutes: 60 },
  { label: '2 horas', minutes: 120 },
  { label: 'Hasta que la reanude', minutes: null },
];
/** «Hasta que la reanude» se guarda como una pausa de 30 días. */
export const PAUSE_INDEFINITE_MIN = 30 * 24 * 60;

/** Estado que ven el dueño y el personal (para pausar y reanudar). */
export interface OnlinePauseDto extends OnlineStatus {
  pausedUntil: string | null;
}

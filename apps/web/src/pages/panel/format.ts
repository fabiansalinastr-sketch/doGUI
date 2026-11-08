import { formatCents, TIMEZONE } from '@dogui/shared';

/** "8 nov" a partir de una fecha YYYY-MM-DD (fecha calendario, sin zona horaria). */
export function shortDay(dateKey: string): string {
  return new Intl.DateTimeFormat('es-EC', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })
    .format(new Date(`${dateKey}T12:00:00Z`))
    .replace('.', '');
}

/** "domingo, 8 de noviembre" */
export function longDay(dateKey: string): string {
  return new Intl.DateTimeFormat('es-EC', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${dateKey}T12:00:00Z`));
}

/** Hora local de Ecuador: "14:05". */
export function time(iso: string): string {
  return new Intl.DateTimeFormat('es-EC', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: TIMEZONE,
  }).format(new Date(iso));
}

/** "8 nov, 14:05" en hora de Ecuador. */
export function dayTime(iso: string): string {
  return new Intl.DateTimeFormat('es-EC', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: TIMEZONE,
  })
    .format(new Date(iso))
    .replace('.', '');
}

export function minutes(m: number | null): string {
  if (m === null) return '—';
  return `${m.toLocaleString('es-EC', { maximumFractionDigits: 1 })} min`;
}

export function plural(n: number, one: string, many: string): string {
  return `${n.toLocaleString('es-EC')} ${n === 1 ? one : many}`;
}

/** Monto con signo: "+$2,00", "−$7,75", "$0,00". */
export function signedCents(cents: number): string {
  const sign = cents > 0 ? '+' : cents < 0 ? '−' : '';
  return `${sign}${formatCents(Math.abs(cents))}`;
}

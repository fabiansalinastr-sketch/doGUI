import { LOCALE, TIMEZONE } from './constants';

/**
 * Fecha calendario (YYYY-MM-DD) de un instante, en la zona horaria del restaurante.
 * Ecuador continental no tiene horario de verano, pero se usa Intl para no asumirlo.
 */
export function localDateKey(date: Date, timeZone: string = TIMEZONE): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Hora local (0–23) de un instante en la zona horaria del restaurante. */
export function localHour(date: Date, timeZone: string = TIMEZONE): number {
  const h = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(date);
  return Number(h);
}

export function formatDateTime(date: Date, timeZone: string = TIMEZONE): string {
  return new Intl.DateTimeFormat(LOCALE, {
    timeZone,
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date);
}

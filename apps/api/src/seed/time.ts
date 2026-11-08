/**
 * Utilidades de fecha para el seed. Ecuador continental es UTC−5 todo el año (sin horario de
 * verano), así que aquí basta un desfase fijo para construir horas locales.
 * Los reportes de la API NO usan este atajo: convierten con la zona America/Guayaquil.
 */
const OFFSET_MINUTES = 5 * 60;

function parts(dateKey: string): [number, number, number] {
  const [y, m, d] = dateKey.split('-').map(Number);
  return [y!, m!, d!];
}

/** Instante UTC correspondiente a `minutes` minutos desde la medianoche local de `dateKey`. */
export function localTime(dateKey: string, minutes: number): Date {
  const [y, m, d] = parts(dateKey);
  return new Date(Date.UTC(y, m - 1, d) + (minutes + OFFSET_MINUTES) * 60_000);
}

export function addDays(dateKey: string, days: number): string {
  const [y, m, d] = parts(dateKey);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** 0 = domingo … 6 = sábado. */
export function weekday(dateKey: string): number {
  const [y, m, d] = parts(dateKey);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

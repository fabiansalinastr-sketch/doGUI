import {
  etaLabel,
  type OnlinePauseDto,
  onlineStatus,
  type OnlineStatus,
  validWeekHours,
  type WeekHours,
} from '@dogui/shared';
import { ConflictException } from '@nestjs/common';
import { type Restaurant } from '@prisma/client';

/** Horario guardado (si es válido) o null = sin horario (siempre abierto). */
export function hoursOf(r: Restaurant): WeekHours | null {
  return validWeekHours(r.onlineHours) ? (r.onlineHours as WeekHours) : null;
}

export function statusOf(r: Restaurant, now = new Date()): OnlineStatus {
  return onlineStatus(hoursOf(r), r.onlinePausedUntil, now, r.timezone);
}

export function pauseOf(r: Restaurant): OnlinePauseDto {
  const s = statusOf(r);
  return {
    ...s,
    pausedUntil: s.reason === 'PAUSA' ? (r.onlinePausedUntil?.toISOString() ?? null) : null,
  };
}

export function etaOf(r: Restaurant): string | null {
  return etaLabel(r.onlineEtaMin, r.onlineEtaMax);
}

/** No se aceptan pedidos fuera de horario ni en pausa (el servidor lo exige, no solo la pantalla). */
export function assertOpen(r: Restaurant): void {
  const s = statusOf(r);
  if (s.open) return;
  const when = s.opensAt ? ` Vuelve a recibir pedidos ${s.opensAt}.` : '';
  throw new ConflictException(
    s.reason === 'PAUSA'
      ? `En este momento no estamos recibiendo pedidos.${when}`
      : `Estamos fuera del horario de pedidos.${when}`,
  );
}

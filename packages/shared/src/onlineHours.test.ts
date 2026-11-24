import { describe, expect, it } from 'vitest';
import { etaLabel, localClock, onlineStatus, validWeekHours, type WeekHours } from './onlineHours';

const TZ = 'America/Guayaquil'; // UTC−5, sin horario de verano
/** Fecha UTC para una hora local de Guayaquil. 2026-11-23 es lunes. */
const at = (day: number, hhmm: string) =>
  new Date(Date.UTC(2026, 10, 22 + day, Number(hhmm.slice(0, 2)) + 5, Number(hhmm.slice(3))));

const week: WeekHours = [
  null, // domingo cerrado
  { open: '11:00', close: '22:00' },
  { open: '11:00', close: '22:00' },
  { open: '11:00', close: '22:00' },
  { open: '11:00', close: '22:00' },
  { open: '18:00', close: '02:00' }, // viernes hasta la madrugada
  { open: '12:00', close: '23:00' },
];

describe('horario de pedidos online', () => {
  it('lee la hora local del negocio', () => {
    expect(localClock(at(1, '09:30'), TZ)).toEqual({ day: 1, minute: 570 });
  });

  it('abierto dentro del horario y cerrado fuera, con la próxima apertura', () => {
    expect(onlineStatus(week, null, at(1, '12:00'), TZ).open).toBe(true);
    expect(onlineStatus(week, null, at(1, '09:00'), TZ)).toEqual({
      open: false,
      reason: 'HORARIO',
      opensAt: 'hoy a las 11:00',
    });
    expect(onlineStatus(week, null, at(1, '22:30'), TZ).opensAt).toBe('mañana a las 11:00');
    // Sábado de noche → domingo cerrado → lunes.
    expect(onlineStatus(week, null, at(6, '23:30'), TZ).opensAt).toBe('el lunes a las 11:00');
  });

  it('un horario que pasa la medianoche sigue abierto de madrugada', () => {
    expect(onlineStatus(week, null, at(5, '23:59'), TZ).open).toBe(true);
    expect(onlineStatus(week, null, at(6, '01:30'), TZ).open).toBe(true);
    expect(onlineStatus(week, null, at(6, '02:30'), TZ).open).toBe(false);
  });

  it('sin horario siempre abierto; la pausa manda', () => {
    expect(onlineStatus(null, null, at(0, '04:00'), TZ).open).toBe(true);
    const s = onlineStatus(null, at(1, '13:30'), at(1, '12:45'), TZ);
    expect(s).toEqual({ open: false, reason: 'PAUSA', opensAt: 'hoy a las 13:30' });
    expect(onlineStatus(null, at(1, '12:00'), at(1, '12:45'), TZ).open).toBe(true);
    expect(onlineStatus(null, at(30, '12:00'), at(1, '12:45'), TZ).opensAt).toBeNull();
  });

  it('valida el horario y arma el tiempo estimado', () => {
    expect(validWeekHours(week)).toBe(true);
    expect(validWeekHours(week.slice(0, 6))).toBe(false);
    expect(validWeekHours([...week.slice(0, 6), { open: '25:00', close: '10:00' }])).toBe(false);
    expect(etaLabel(35, 45)).toBe('35–45 min');
    expect(etaLabel(40, null)).toBe('40 min');
    expect(etaLabel(null, null)).toBeNull();
  });
});

/** Consumo a partir del contador acumulado de energía (kWh) que lleva el nodo. */
export interface Consumo {
  /** null = en el período no llegó ningún contador. */
  totalKwh: number | null;
  porDia: { dia: string; kwh: number }[];
}

const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' });
const redondear = (v: number) => Math.round(v * 1000) / 1000;

/** `filas` en orden de tiempo. Cada diferencia se anota en el día de la lectura más nueva. */
export function consumoPorDia(filas: { createdAt: Date; energyKwh: number | null }[]): Consumo {
  const dias = new Map<string, number>();
  let anterior: number | null = null;
  let total = 0;
  for (const f of filas) {
    if (f.energyKwh === null) continue;
    // Si el contador baja es que se reinició: ese salto no se cuenta.
    const suma = anterior === null ? 0 : Math.max(0, f.energyKwh - anterior);
    anterior = f.energyKwh;
    const d = dia.format(f.createdAt);
    dias.set(d, (dias.get(d) ?? 0) + suma);
    total += suma;
  }
  return {
    totalKwh: anterior === null ? null : redondear(total),
    porDia: [...dias].map(([d, kwh]) => ({ dia: d, kwh: redondear(kwh) })),
  };
}

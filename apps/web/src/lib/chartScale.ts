/** Escalas y formatos de los ejes de los gráficos. */

/** Escala "redonda" para el eje Y: 0, 250, 500, 750, 1000… */
export function niceTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? 10 * pow;
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return ticks;
}

/** Eje de dinero: "$1.250" bajo 10 mil dólares, "$12,5 mil" desde ahí. */
export function formatAxisMoney(cents: number): string {
  const dollars = cents / 100;
  if (Math.abs(dollars) < 10_000) return `$${Math.round(dollars).toLocaleString('es-EC')}`;
  return `$${(dollars / 1000).toLocaleString('es-EC', { maximumFractionDigits: 1 })} mil`;
}

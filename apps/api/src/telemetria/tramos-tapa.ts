/** Un intervalo en el que la tapa estuvo en el mismo estado. */
export interface TramoTapa {
  desde: string;
  hasta: string;
  abierta: boolean;
}

/** Más silencio que esto y no se sabe cómo estaba la tapa (el latido es de 1 minuto). */
const HUECO_MS = 5 * 60_000;
const LATIDO_MS = 60_000;

/**
 * Convierte lecturas (ordenadas de la más vieja a la más nueva) en intervalos abierta/cerrada.
 * Se calcula con todas las lecturas, no con las recortadas para el gráfico: así no se pierde una
 * apertura breve.
 */
export function tramosTapa(
  filas: { createdAt: Date; lidOpen: boolean | null }[],
  ahora: Date,
): TramoTapa[] {
  const tramos: { desde: number; hasta: number; abierta: boolean }[] = [];
  filas.forEach((f, i) => {
    if (f.lidOpen === null) return;
    const inicio = f.createdAt.getTime();
    const siguiente = filas[i + 1]?.createdAt.getTime();
    const fin =
      siguiente !== undefined && siguiente - inicio <= HUECO_MS
        ? siguiente
        : Math.min(inicio + LATIDO_MS, ahora.getTime());
    const previo = tramos[tramos.length - 1];
    if (previo && previo.abierta === f.lidOpen && previo.hasta >= inicio) previo.hasta = fin;
    else tramos.push({ desde: inicio, hasta: fin, abierta: f.lidOpen });
  });
  return tramos.map((s) => ({
    desde: new Date(s.desde).toISOString(),
    hasta: new Date(s.hasta).toISOString(),
    abierta: s.abierta,
  }));
}

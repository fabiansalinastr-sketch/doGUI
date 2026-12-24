export type TipoMovimiento = 'GOLPE' | 'MOVIMIENTO' | 'GOLPE_MOVIMIENTO';

export interface Movimiento {
  t: string;
  tipo: TipoMovimiento;
}

const TIPOS: string[] = ['GOLPE', 'MOVIMIENTO', 'GOLPE_MOVIMIENTO'];
/** El nodo repite cada alerta unas veces seguidas; el siguiente aviso real tarda al menos 30 s. */
const REPETIDO_MS = 10_000;

/** Golpes y movimientos de una lista ordenada de la más vieja a la más nueva. */
export function movimientos(filas: { createdAt: Date; event: string }[]): Movimiento[] {
  const salida: Movimiento[] = [];
  const ultimo = new Map<string, number>();
  for (const f of filas) {
    if (!TIPOS.includes(f.event)) continue;
    const t = f.createdAt.getTime();
    const previo = ultimo.get(f.event);
    ultimo.set(f.event, t);
    if (previo !== undefined && t - previo < REPETIDO_MS) continue;
    salida.push({ t: f.createdAt.toISOString(), tipo: f.event as TipoMovimiento });
  }
  return salida;
}

/**
 * Cuándo ocurrió una lectura. El receptor manda `haceSegundos` cuando la guardó sin internet y la
 * sube después; así las gráficas la ponen en su hora y no en la de llegada.
 */
export function momentoDeLectura(haceSegundos: number | undefined, ahora: Date): Date {
  return new Date(ahora.getTime() - (haceSegundos ?? 0) * 1000);
}

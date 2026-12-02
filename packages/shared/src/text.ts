/** «1 plato», «3 platos»: cantidad con su palabra en singular o plural (sin «plato(s)»). */
export function plural(n: number, one: string, many: string): string {
  return `${n.toLocaleString('es-EC')} ${n === 1 ? one : many}`;
}

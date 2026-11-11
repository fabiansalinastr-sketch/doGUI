import { type CartaRequestItem } from '@dogui/shared';

/** Llamadas de la carta del cliente: sin sesión ni token, solo el código del QR. */
export async function cartaFetch<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/carta/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error('Sin conexión. Revisa el Wi-Fi e intenta de nuevo.');
  }
  if (!res.ok) {
    let message = 'Algo salió mal. Intenta de nuevo.';
    try {
      const b = (await res.json()) as { message?: string };
      if (b.message) message = b.message;
    } catch {
      /* respuesta sin cuerpo */
    }
    if (res.status === 429) message = 'Demasiados intentos. Espera un momento.';
    if (res.status >= 502) message = 'Sin conexión con el local. Intenta de nuevo.';
    throw new Error(message);
  }
  return (await res.json()) as T;
}

function read<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* modo privado: no se guarda, pero todo funciona */
  }
}

/** Identifica este celular ante el local (para mostrarle sus pedidos). No es una cuenta. */
export function deviceKey(): string {
  let k = read<string | null>('dogui.carta.dispositivo', null);
  if (!k) {
    k = crypto.randomUUID();
    write('dogui.carta.dispositivo', k);
  }
  return k;
}

export interface CartaLine extends CartaRequestItem {
  /** Clave local de la línea (mismo plato con otras notas u opciones = otra línea). */
  key: string;
  /** Texto de las opciones elegidas y lo que suman por unidad. */
  options?: string | null;
  extraCents?: number;
}

export const loadCartaCart = (token: string) =>
  read<CartaLine[]>(`dogui.carta.pedido.${token}`, []);
export const saveCartaCart = (token: string, lines: CartaLine[]) =>
  write(`dogui.carta.pedido.${token}`, lines);
export const loadGuestName = () => read<string>('dogui.carta.nombre', '');
export const saveGuestName = (name: string) => write('dogui.carta.nombre', name);

/** Agrega al carrito; si ya está el mismo plato con las mismas notas, suma la cantidad. */
export function addToCart(
  lines: CartaLine[],
  item: CartaRequestItem & { options?: string | null; extraCents?: number },
): CartaLine[] {
  const notes = item.notes?.trim() || null;
  const key = (ids?: string[]) => [...(ids ?? [])].sort().join(',');
  const same = lines.find(
    (l) =>
      l.dishId === item.dishId &&
      (l.notes ?? null) === notes &&
      key(l.optionIds) === key(item.optionIds),
  );
  if (same) {
    return lines.map((l) => (l === same ? { ...l, quantity: l.quantity + item.quantity } : l));
  }
  return [...lines, { ...item, notes, key: crypto.randomUUID() }];
}

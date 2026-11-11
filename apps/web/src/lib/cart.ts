import { MAX_QUANTITY, type NewItemInput } from '@dogui/shared';
import { uuid } from './uuid';

/**
 * Carrito del mesero para una mesa. Lógica pura (sin React) para poder probarla.
 * Cada línea tiene su `clientId` desde que se crea, y el envío guarda los ids del pedido y de
 * la ronda: si el envío falla y se reintenta, el servidor reconoce los mismos ids y no duplica.
 */
export interface CartLine {
  clientId: string;
  dishId: string;
  name: string;
  priceCents: number;
  quantity: number;
  notes: string;
  /** Opciones elegidas (guarnición, extras): ids y texto. El precio ya incluye los extras. */
  optionIds?: string[];
  options?: string | null;
}

export interface Cart {
  lines: CartLine[];
  /** Ids del envío en curso (se fijan al pulsar "Enviar" y se reutilizan en reintentos). */
  orderClientId: string | null;
  roundClientId: string | null;
}

export const emptyCart = (): Cart => ({ lines: [], orderClientId: null, roundClientId: null });

/** Cualquier cambio en el contenido invalida los ids del envío pendiente. */
const edited = (cart: Cart, lines: CartLine[]): Cart => ({
  lines,
  orderClientId: null,
  roundClientId: null,
});

const sameOptions = (a: readonly string[] | undefined, b: readonly string[] | undefined) =>
  [...(a ?? [])].sort().join(',') === [...(b ?? [])].sort().join(',');

/**
 * Agrega un plato: si ya hay una línea del mismo plato, con las mismas opciones y SIN notas,
 * suma uno a esa línea. Con opciones, el precio de la línea incluye los extras.
 */
export function addDish(
  cart: Cart,
  dish: { id: string; name: string; priceCents: number },
  options?: { optionIds: string[]; label: string | null; extraCents: number },
): Cart {
  const optionIds = options?.optionIds ?? [];
  const idx = cart.lines.findIndex(
    (l) => l.dishId === dish.id && l.notes === '' && sameOptions(l.optionIds, optionIds),
  );
  if (idx >= 0) return setQuantity(cart, cart.lines[idx]!.clientId, cart.lines[idx]!.quantity + 1);
  return edited(cart, [
    ...cart.lines,
    {
      clientId: uuid(),
      dishId: dish.id,
      name: dish.name,
      priceCents: dish.priceCents + (options?.extraCents ?? 0),
      quantity: 1,
      notes: '',
      optionIds,
      options: options?.label ?? null,
    },
  ]);
}

export function setQuantity(cart: Cart, clientId: string, quantity: number): Cart {
  if (quantity <= 0) return removeLine(cart, clientId);
  const q = Math.min(quantity, MAX_QUANTITY);
  return edited(
    cart,
    cart.lines.map((l) => (l.clientId === clientId ? { ...l, quantity: q } : l)),
  );
}

export function setNotes(cart: Cart, clientId: string, notes: string): Cart {
  return edited(
    cart,
    cart.lines.map((l) => (l.clientId === clientId ? { ...l, notes } : l)),
  );
}

/** Divide una unidad de la línea en una línea nueva (p. ej. "uno de los dos, sin cebolla"). */
export function splitOne(cart: Cart, clientId: string): Cart {
  const line = cart.lines.find((l) => l.clientId === clientId);
  if (!line || line.quantity < 2) return cart;
  const idx = cart.lines.indexOf(line);
  const lines = [...cart.lines];
  lines[idx] = { ...line, quantity: line.quantity - 1 };
  lines.splice(idx + 1, 0, { ...line, clientId: uuid(), quantity: 1, notes: '' });
  return edited(cart, lines);
}

export function removeLine(cart: Cart, clientId: string): Cart {
  return edited(
    cart,
    cart.lines.filter((l) => l.clientId !== clientId),
  );
}

export function cartTotals(cart: Cart): { units: number; cents: number } {
  return cart.lines.reduce(
    (acc, l) => ({ units: acc.units + l.quantity, cents: acc.cents + l.quantity * l.priceCents }),
    { units: 0, cents: 0 },
  );
}

/** Fija los ids del envío (si no existen) y devuelve el carrito listo para enviar. */
export function prepareSend(cart: Cart): Cart {
  return {
    ...cart,
    orderClientId: cart.orderClientId ?? uuid(),
    roundClientId: cart.roundClientId ?? uuid(),
  };
}

export function toItems(cart: Cart): NewItemInput[] {
  return cart.lines.map((l) => ({
    clientId: l.clientId,
    dishId: l.dishId,
    quantity: l.quantity,
    notes: l.notes.trim() || null,
    ...(l.optionIds?.length ? { optionIds: l.optionIds } : {}),
  }));
}

/** Agrega o quita una nota rápida del texto de notas ("Sin cebolla, Para llevar"). */
export function toggleQuickNote(notes: string, note: string): string {
  const parts = notes
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const has = parts.some((p) => p.toLowerCase() === note.toLowerCase());
  return (
    has ? parts.filter((p) => p.toLowerCase() !== note.toLowerCase()) : [...parts, note]
  ).join(', ');
}

const cartKey = (tableId: string) => `dogui.cart.${tableId}`;

/** Carrito de una mesa (vive en la pestaña: sessionStorage). */
export function loadCart(tableId: string): Cart {
  try {
    const raw = sessionStorage.getItem(cartKey(tableId));
    return raw ? (JSON.parse(raw) as Cart) : emptyCart();
  } catch {
    return emptyCart();
  }
}

export function saveCart(tableId: string, cart: Cart): void {
  try {
    if (cart.lines.length === 0) sessionStorage.removeItem(cartKey(tableId));
    else sessionStorage.setItem(cartKey(tableId), JSON.stringify(cart));
  } catch {
    // sin almacenamiento: el carrito vive solo en memoria
  }
}

/**
 * "Repetir ronda": agrega al carrito los platos de una ronda (con sus notas). Si ya hay una línea
 * igual sin enviar, suma la cantidad en vez de duplicarla.
 */
export function addLines(
  cart: Cart,
  items: readonly {
    dishId: string;
    name: string;
    priceCents: number;
    quantity: number;
    notes: string;
    optionIds?: string[];
    options?: string | null;
  }[],
): Cart {
  let lines = [...cart.lines];
  for (const it of items) {
    const same = lines.findIndex(
      (l) =>
        l.dishId === it.dishId && l.notes === it.notes && sameOptions(l.optionIds, it.optionIds),
    );
    if (same >= 0) {
      lines = lines.map((l, k) => (k === same ? { ...l, quantity: l.quantity + it.quantity } : l));
    } else {
      lines.push({ clientId: uuid(), ...it });
    }
  }
  return edited(cart, lines);
}

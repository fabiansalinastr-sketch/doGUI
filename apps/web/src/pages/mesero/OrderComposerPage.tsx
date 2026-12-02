import { ArrowLeft } from 'lucide-react';
import {
  type DishDto,
  formatCents,
  type MenuResponse,
  resolveOptions,
  type OrderDto,
  QUICK_NOTES,
  splitByStation,
  normalizeGuestName,
  type PopularDishesResponse,
} from '@dogui/shared';
import { useCallback, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { AppShell } from '@/components/AppShell';
import { MenuBrowser } from '@/components/MenuBrowser';
import { OptionGroupsPicker } from '@/components/OptionGroupsPicker';
import { ErrorText, Modal, TextInput } from '@/components/ui';
import { errorMessage, useAction } from '@/hooks/useApi';
import { useCachedGet } from '@/hooks/useCachedGet';
import { useTableInfo } from '@/hooks/useTableInfo';
import { useMenu } from '@/hooks/useMenu';
import { apiFetch, isNetworkError } from '@/lib/api';
import { isOnline } from '@/lib/network';
import { enqueue, useOutbox } from '@/offline/outbox';
import {
  addDish,
  cartTotals,
  emptyCart,
  loadCart,
  prepareSend,
  removeLine,
  saveCart,
  setNotes,
  setQuantity,
  splitOne,
  toItems,
  toggleQuickNote,
  type Cart,
} from '@/lib/cart';
import { ic } from '@/lib/icon';

/** Resumen "Cocina (3) · Parrilla (1)" de lo que se envió a cada estación. */
function sentSummary(menu: MenuResponse | null, cart: Cart): string {
  // Un plato con estaciones adicionales llega a cada una de ellas.
  const stationsOf = new Map(
    (menu?.categories ?? [])
      .flatMap((c) => c.dishes)
      .map((d) => [d.id, [d.stationId, ...(d.extraStationIds ?? [])]]),
  );
  const names = new Map((menu?.stations ?? []).map((s) => [s.id, s.name]));
  return splitByStation(
    cart.lines.flatMap((l) =>
      (stationsOf.get(l.dishId) ?? ['?']).map((stationId) => ({ ...l, stationId })),
    ),
  )
    .map(
      (g) =>
        `${names.get(g.stationId) ?? 'Cocina'} (${g.items.reduce((n, l) => n + l.quantity, 0)})`,
    )
    .join(' · ');
}

export function OrderComposerPage() {
  const { tableId = '' } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { menu, error: menuError } = useMenu();
  const popular = useCachedGet<PopularDishesResponse>('/menu/popular', 'popular');
  const action = useAction();
  const { setError } = action;

  const { me } = useAuth();
  const { entries } = useOutbox();
  const [cart, setCartState] = useState<Cart>(() => loadCart(tableId));
  // Con copia local: sin conexión se sigue sabiendo qué mesa es y si ya tenía pedido.
  const tablesQ = useTableInfo(tableId);
  const orderQ = useCachedGet<OrderDto | undefined>(`/tables/${tableId}/order`, `order.${tableId}`);
  const table = tablesQ.table;
  const order = orderQ.loaded ? (orderQ.data ?? null) : undefined;
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingNotes, setEditingNotes] = useState<string | null>(null);
  const [picking, setPicking] = useState<DishDto | null>(null);
  const [pickIds, setPickIds] = useState<string[]>([]);
  const [pickTried, setPickTried] = useState(false);
  const pickResult = picking ? resolveOptions(picking.name, picking.optionGroups, pickIds) : null;

  function addPicked() {
    if (!picking || !pickResult) return;
    if (!pickResult.ok) {
      setPickTried(true);
      return;
    }
    setCart(
      addDish(cart, picking, {
        optionIds: pickResult.selected.map((o) => o.id),
        label: pickResult.label,
        extraCents: pickResult.extraCents,
      }),
    );
    setPicking(null);
  }

  const setCart = useCallback(
    (next: Cart) => {
      setCartState(next);
      saveCart(tableId, next);
    },
    [tableId],
  );

  // Envíos de esta mesa que siguen en la cola del dispositivo (se respetará su orden).
  const queuedHere = entries.filter((e) => e.tableId === tableId && e.status === 'pendiente');
  const queuedCreate = entries.find(
    (e) => e.kind === 'createOrder' && e.tableId === tableId && e.status !== 'error',
  );

  const dishes = useMemo(
    () => new Map((menu?.categories ?? []).flatMap((c) => c.dishes).map((d) => [d.id, d])),
    [menu],
  );
  const unavailable = cart.lines.filter((l) => !dishes.get(l.dishId)?.available);
  const qtyByDish = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of cart.lines) m.set(l.dishId, (m.get(l.dishId) ?? 0) + l.quantity);
    return m;
  }, [cart]);
  const totals = cartTotals(cart);

  const [sending, setSending] = useState(false);

  async function send() {
    if (!me) return;
    const ready = prepareSend(cart);
    setCart(ready); // los ids quedan guardados: un reintento no duplica el pedido
    const summary = sentSummary(menu, ready);
    const items = toItems(ready);
    const createBody = {
      clientId: ready.orderClientId!,
      roundClientId: ready.roundClientId!,
      tableId,
      guests: Number(params.get('personas')) || null,
      guestName: normalizeGuestName(params.get('nombre')),
      items,
    };

    /** Sin conexión: se guarda en el dispositivo y se envía solo al volver la conexión. */
    const queue = async () => {
      const base = {
        id: ready.roundClientId!,
        restaurantId: me.restaurant.id,
        userId: me.user.id,
        userName: me.user.name,
        tableId,
        tableName: table?.name ?? 'Mesa',
        lines: ready.lines.map((l) => ({
          name: l.name,
          quantity: l.quantity,
          notes: l.notes.trim() || null,
        })),
      };
      const round = { clientId: ready.roundClientId!, items };
      if (order) await enqueue({ ...base, kind: 'addRound', orderId: order.id, body: round });
      else if (queuedCreate?.kind === 'createOrder') {
        await enqueue({
          ...base,
          kind: 'addRound',
          orderClientId: queuedCreate.body.clientId,
          body: round,
        });
      } else await enqueue({ ...base, kind: 'createOrder', body: createBody });
      setCart(emptyCart());
      navigate(`/mesero/mesa/${tableId}`, {
        replace: true,
        state: {
          sent: 'Sin conexión: el pedido quedó guardado en este dispositivo y se enviará a cocina al volver la conexión.',
        },
      });
    };

    setSending(true);
    setError(null);
    try {
      // Si ya hay envíos de esta mesa en cola, este va detrás de ellos para respetar el orden.
      if (!isOnline() || queuedHere.length > 0 || (!order && queuedCreate)) {
        await queue();
        return;
      }
      const result = order
        ? await apiFetch<OrderDto>(`/orders/${order.id}/rounds`, {
            method: 'POST',
            body: { clientId: ready.roundClientId, items },
          })
        : await apiFetch<OrderDto>('/orders', { method: 'POST', body: createBody });
      setCart(emptyCart());
      navigate(`/mesero/mesa/${result.tableId}`, {
        replace: true,
        state: { sent: `Enviado a ${summary}.` },
      });
    } catch (e) {
      if (isNetworkError(e)) await queue();
      else setError(errorMessage(e));
    } finally {
      setSending(false);
    }
  }

  const title = table
    ? `${table.name} · ${order ? `agregar a #${order.number}` : 'nuevo pedido'}`
    : 'Pedido';

  return (
    <AppShell title={title}>
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 px-4 pb-32 pt-3">
        <Link to={`/mesero/mesa/${tableId}`} className="btn-secondary self-start text-base">
          <ArrowLeft className={ic} aria-hidden /> Volver a la mesa
        </Link>
        <ErrorText>{menuError ?? (sheetOpen ? null : action.error)}</ErrorText>
        {menu ? (
          <MenuBrowser
            menu={menu}
            popularIds={popular.data?.dishIds}
            renderAction={(d) => {
              const q = qtyByDish.get(d.id) ?? 0;
              return (
                <button
                  type="button"
                  onClick={() => {
                    // Con opciones (guarnición, extras…), primero se eligen.
                    if (d.optionGroups?.length) {
                      setPicking(d);
                      setPickIds([]);
                      setPickTried(false);
                    } else setCart(addDish(cart, d));
                  }}
                  aria-label={`Agregar ${d.name}`}
                  className={`flex h-14 min-w-14 shrink-0 items-center justify-center rounded-2xl px-3 text-2xl font-extrabold transition active:scale-95 ${
                    q > 0 ? 'bg-slate-100 text-slate-950' : 'bg-slate-800 text-slate-100'
                  }`}
                >
                  {q > 0 ? q : '+'}
                </button>
              );
            }}
          />
        ) : (
          <p className="text-slate-400">Cargando menú…</p>
        )}
      </div>

      {/* Barra del pedido */}
      {totals.units > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-800 bg-slate-950/95 p-3 backdrop-blur">
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            className="btn-primary mx-auto flex h-16 w-full max-w-2xl justify-between text-xl"
          >
            <span>Ver pedido · {totals.units}</span>
            <span>{formatCents(totals.cents)}</span>
          </button>
        </div>
      )}

      <Modal
        open={picking !== null}
        title={picking?.name ?? ''}
        onClose={() => setPicking(null)}
        footer={
          <button type="button" className="btn-primary h-14 flex-1 text-xl" onClick={addPicked}>
            Agregar
            {picking && pickResult?.ok
              ? ` · ${formatCents(picking.priceCents + pickResult.extraCents)}`
              : ''}
          </button>
        }
      >
        {picking && (
          <>
            <OptionGroupsPicker
              groups={picking.optionGroups}
              selected={pickIds}
              onChange={setPickIds}
              showMissing={pickTried}
            />
            {pickTried && pickResult && !pickResult.ok && <ErrorText>{pickResult.error}</ErrorText>}
          </>
        )}
      </Modal>

      <Modal
        open={sheetOpen}
        title={table ? `Pedido para ${table.name}` : 'Pedido'}
        onClose={() => setSheetOpen(false)}
        footer={
          <button
            type="button"
            className="btn-primary h-14 flex-1 text-xl"
            disabled={
              sending || cart.lines.length === 0 || unavailable.length > 0 || order === undefined
            }
            onClick={send}
          >
            {sending ? 'Enviando…' : `Enviar a cocina · ${formatCents(totals.cents)}`}
          </button>
        }
      >
        {cart.lines.length === 0 && <p className="text-slate-400">El pedido está vacío.</p>}
        <ul className="flex flex-col gap-3">
          {cart.lines.map((l) => {
            const out = !dishes.get(l.dishId)?.available;
            return (
              <li
                key={l.clientId}
                className={`flex flex-col gap-2 rounded-2xl p-3 ${out ? 'bg-red-950/60 ring-1 ring-red-700' : 'bg-slate-800'}`}
              >
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-lg font-bold leading-tight">{l.name}</p>
                    {l.options && (
                      <p className="text-sm font-semibold text-brand-300">{l.options}</p>
                    )}
                    <p className="text-sm text-slate-400">
                      {formatCents(l.priceCents * l.quantity)}
                    </p>
                    {out && <p className="font-bold text-red-300">Agotado: quítalo del pedido</p>}
                  </div>
                  <button
                    type="button"
                    className="btn-secondary h-12 w-12 px-0 text-2xl"
                    aria-label={`Quitar uno de ${l.name}`}
                    onClick={() => setCart(setQuantity(cart, l.clientId, l.quantity - 1))}
                  >
                    −
                  </button>
                  <span className="w-8 text-center text-2xl font-extrabold" aria-label="Cantidad">
                    {l.quantity}
                  </span>
                  <button
                    type="button"
                    className="btn-secondary h-12 w-12 px-0 text-2xl"
                    aria-label={`Agregar uno de ${l.name}`}
                    onClick={() => setCart(setQuantity(cart, l.clientId, l.quantity + 1))}
                  >
                    +
                  </button>
                </div>

                {l.notes && editingNotes !== l.clientId && (
                  <p className="font-semibold text-amber-300">“{l.notes}”</p>
                )}

                {editingNotes === l.clientId ? (
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap gap-2">
                      {[
                        ...new Set([...(dishes.get(l.dishId)?.quickNotes ?? []), ...QUICK_NOTES]),
                      ].map((n) => {
                        const on = l.notes.toLowerCase().includes(n.toLowerCase());
                        return (
                          <button
                            key={n}
                            type="button"
                            onClick={() =>
                              setCart(setNotes(cart, l.clientId, toggleQuickNote(l.notes, n)))
                            }
                            className={`min-h-touch rounded-full px-4 font-semibold ${on ? 'bg-amber-500 text-slate-950' : 'bg-slate-700'}`}
                          >
                            {n}
                          </button>
                        );
                      })}
                    </div>
                    <TextInput
                      value={l.notes}
                      maxLength={140}
                      placeholder="Otra indicación…"
                      aria-label={`Notas de ${l.name}`}
                      onChange={(e) => setCart(setNotes(cart, l.clientId, e.target.value))}
                    />
                    <button
                      type="button"
                      className="btn-secondary text-base"
                      onClick={() => setEditingNotes(null)}
                    >
                      Listo
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn-secondary text-base"
                      onClick={() => setEditingNotes(l.clientId)}
                    >
                      {l.notes ? 'Editar notas' : 'Agregar notas'}
                    </button>
                    {l.quantity > 1 && (
                      <button
                        type="button"
                        className="btn-secondary text-base"
                        onClick={() => setCart(splitOne(cart, l.clientId))}
                        title="Para indicar algo distinto en una de las unidades"
                      >
                        Separar uno
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn text-base text-red-300"
                      onClick={() => setCart(removeLine(cart, l.clientId))}
                    >
                      Quitar
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <ErrorText>{action.error}</ErrorText>
      </Modal>
    </AppShell>
  );
}

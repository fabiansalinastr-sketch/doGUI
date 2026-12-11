import { Bike, Banknote, MessageCircle, Package, ReceiptText, Truck, XCircle } from 'lucide-react';
import {
  type DriverDto,
  type OnlineOrdersSummaryDto,
  formatCents,
  nextStoreOrderStatus,
  SocketEvents,
  STORE_ORDER_STATUS_LABELS,
  type StoreOrderDto,
  whatsappNumber,
} from '@dogui/shared';
import { type FormEvent, useState } from 'react';
import { ProofPhotoLink } from '@/components/ProofPhoto';
import { Link } from 'react-router-dom';
import { EnableAlerts } from '@/components/EnableAlerts';
import { OnlinePauseControl } from '@/components/OnlinePauseControl';
import { ErrorText, Field, Modal, Select, TextInput } from '@/components/ui';
import { useAuth } from '@/auth/useAuth';
import { PaymentModal } from '../caja/PaymentModal';
import { useAction, useApiGet } from '@/hooks/useApi';
import { useLiveReload } from '@/hooks/useLiveReload';
import { apiFetch } from '@/lib/api';
import { ic } from '@/lib/icon';

const LIVE = [SocketEvents.STORE_ORDERS_CHANGED] as const;
const when = (iso: string) =>
  new Date(iso).toLocaleString('es-EC', { dateStyle: 'short', timeStyle: 'short' });

const ACTION: Record<string, string> = {
  CONFIRMADO: 'Confirmar pedido',
  LISTO: 'Listo para retirar',
  ENVIADO: 'Marcar enviado',
  ENTREGADO: 'Entregado',
};
const TONE: Record<string, string> = {
  NUEVO: 'bg-amber-500 text-slate-950',
  CONFIRMADO: 'bg-sky-600 text-white',
  LISTO: 'bg-emerald-600 text-white',
  ENVIADO: 'bg-emerald-600 text-white',
  ENTREGADO: 'bg-slate-700 text-slate-200',
  CANCELADO: 'bg-red-900 text-red-100',
};

/** Pedidos de la tienda online: confirmar (descuenta el stock), preparar, entregar o cancelar. */
export function PedidosWebPage() {
  const [all, setAll] = useState(false);
  const list = useApiGet<StoreOrderDto[]>(`/store-orders${all ? '?todos=1' : ''}`);
  const driverList = useApiGet<DriverDto[]>('/delivery/drivers');
  const drivers = driverList.data ?? [];
  const action = useAction();
  const [cancelling, setCancelling] = useState<StoreOrderDto | null>(null);
  const [charging, setCharging] = useState<{ order: StoreOrderDto; clientId: string } | null>(null);
  const { me } = useAuth();
  // La foto del comprobante es privada: la ven caja y dueño.
  const canSeeProof = me?.user.role === 'CAJERO' || me?.user.role === 'DUENO';
  const summary = useApiGet<OnlineOrdersSummaryDto>('/store-orders/resumen');
  useLiveReload(LIVE, () => {
    void list.reload();
    void summary.reload();
  });

  async function run(path: string, body?: object) {
    if (await action.run(() => apiFetch<StoreOrderDto>(path, { method: 'POST', body }))) {
      await list.reload();
    }
  }

  const orders = list.data ?? [];
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="mr-auto text-2xl font-bold">Pedidos web</h2>
        <EnableAlerts />
        <button type="button" className="btn-secondary text-base" onClick={() => setAll((a) => !a)}>
          {all ? 'Ver solo los abiertos' : 'Ver todos'}
        </button>
      </div>
      {summary.data?.enabled && (
        <OnlinePauseControl pause={summary.data.pause} onChanged={() => void summary.reload()} />
      )}
      <ErrorText>{action.error ?? list.error}</ErrorText>
      {list.data && orders.length === 0 && (
        <p className="rounded-2xl bg-slate-900 p-6 text-center text-slate-400">
          {all ? 'Aún no hay pedidos.' : 'No hay pedidos pendientes.'}{' '}
          <Link to="/tienda/online" className="underline">
            Configura tu tienda online
          </Link>
          .
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {orders.map((o) => {
          const next = nextStoreOrderStatus(o.status, o.delivery);
          const wa = whatsappNumber(o.phone);
          const short = o.status === 'NUEVO' && o.items.some((i) => i.stock < i.quantity);
          return (
            <li
              key={o.id}
              className="flex flex-col gap-3 rounded-2xl bg-slate-900 p-4 ring-1 ring-slate-800"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xl font-extrabold">#{o.number}</span>
                <span className={`rounded-full px-2.5 py-0.5 text-sm font-bold ${TONE[o.status]}`}>
                  {STORE_ORDER_STATUS_LABELS[o.status]}
                </span>
                <span className="text-sm text-slate-400">{when(o.createdAt)}</span>
                <span className="ml-auto text-xl font-extrabold tabular-nums">
                  {formatCents(o.totalCents)}
                </span>
              </div>
              <div className="flex flex-wrap gap-x-6 gap-y-1 text-slate-300">
                <span className="font-semibold text-slate-100">{o.customerName}</span>
                <span>{o.phone}</span>
                <span className="flex items-center gap-1">
                  {o.delivery === 'ENVIO' ? (
                    <Truck className={ic} aria-hidden />
                  ) : (
                    <Package className={ic} aria-hidden />
                  )}
                  {o.delivery === 'ENVIO'
                    ? `Envío${o.zoneName ? ` (${o.zoneName})` : ''}: ${o.address}`
                    : 'Retira en la tienda'}
                </span>
                {o.reference && <span>Ref.: {o.reference}</span>}
                <span>{o.payment === 'TRANSFERENCIA' ? 'Transferencia' : 'Paga al recibir'}</span>
              </div>
              <ul className="divide-y divide-slate-800 rounded-xl bg-slate-950/60 px-3">
                {o.items.map((i) => (
                  <li key={i.variantId} className="flex justify-between gap-3 py-2">
                    <span>
                      {i.quantity} × {i.productName}{' '}
                      <span className="text-slate-400">{i.variantLabel}</span>
                      {o.status === 'NUEVO' && i.stock < i.quantity && (
                        <span className="ml-2 text-sm font-bold text-red-300">
                          (hay {Math.max(i.stock, 0)})
                        </span>
                      )}
                    </span>
                    <span className="tabular-nums">
                      {formatCents(i.unitPriceCents * i.quantity)}
                    </span>
                  </li>
                ))}
                {o.shippingCents > 0 && (
                  <li className="flex justify-between py-2 text-slate-400">
                    <span>Envío</span>
                    <span className="tabular-nums">{formatCents(o.shippingCents)}</span>
                  </li>
                )}
              </ul>
              {o.notes && (
                <p className="rounded-xl bg-amber-950/40 px-3 py-2 text-amber-200">“{o.notes}”</p>
              )}
              {o.cancelReason && <p className="text-red-300">Cancelado: {o.cancelReason}</p>}
              {o.payment === 'TRANSFERENCIA' && !o.paid && o.proofMediaId && (
                <p className="flex flex-wrap items-center gap-2 rounded-xl bg-emerald-500/15 px-3 py-2 font-semibold text-emerald-200">
                  <ReceiptText className={ic} aria-hidden /> El cliente adjuntó el comprobante
                  {o.proofAt ? ` (${when(o.proofAt)})` : ''}. Revisa en tu banco que llegó antes de
                  confirmar.
                  {canSeeProof && (
                    <ProofPhotoLink
                      id={o.proofMediaId}
                      label="Ver comprobante"
                      className="font-bold text-emerald-100 underline"
                    />
                  )}
                </p>
              )}
              {o.collected && !o.paid && (
                <p className="rounded-xl bg-amber-500/15 px-3 py-2 font-semibold text-amber-200">
                  {o.driverName ?? 'El repartidor'} cobró {formatCents(o.chargeTotalCents)}: recibe
                  el dinero y regístralo con «Cobrar en caja».
                </p>
              )}
              {o.delivery === 'ENVIO' && next && (
                <label className="flex flex-wrap items-center gap-2 text-slate-300">
                  <Bike className={ic} aria-hidden />
                  <span className="font-semibold">Repartidor</span>
                  <Select
                    value={o.driverId ?? ''}
                    disabled={action.busy}
                    onChange={(e) =>
                      void run(`/store-orders/${o.id}/driver`, {
                        driverId: e.target.value || null,
                      })
                    }
                    className="w-auto min-w-48"
                  >
                    <option value="">Sin asignar</option>
                    {me && <option value={me.user.id}>Lo llevo yo</option>}
                    {o.driverId &&
                      o.driverId !== me?.user.id &&
                      !drivers.some((d) => d.id === o.driverId) && (
                        <option value={o.driverId}>{o.driverName ?? 'Repartidor'}</option>
                      )}
                    {drivers
                      .filter((d) => d.id !== me?.user.id)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                  </Select>
                  {drivers.length === 0 && (
                    <Link to="/admin/usuarios" className="text-sm underline">
                      Crea un usuario «Repartidor»
                    </Link>
                  )}
                </label>
              )}
              {o.delivery === 'ENVIO' && !next && o.driverName && (
                <p className="text-sm text-slate-400">Repartidor: {o.driverName}</p>
              )}
              {short && (
                <p className="text-sm font-semibold text-red-300">
                  No alcanza el stock de alguna prenda: regístrala en Entrada de mercadería o
                  cancela el pedido.
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {next && (
                  <button
                    type="button"
                    className="btn-primary text-base"
                    disabled={action.busy || short}
                    onClick={() => void run(`/store-orders/${o.id}/advance`)}
                  >
                    {ACTION[next]}
                  </button>
                )}
                {wa && (
                  <a
                    href={`https://wa.me/${wa}?text=${encodeURIComponent(`Hola ${o.customerName}, te escribimos por tu pedido #${o.number}.`)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-secondary text-base"
                  >
                    <MessageCircle className={ic} aria-hidden /> WhatsApp
                  </a>
                )}
                {o.saleId ? (
                  <Link to={`/tienda/venta/${o.saleId}`} className="btn-secondary text-base">
                    <ReceiptText className={ic} aria-hidden /> Cobrado · {o.saleNumber}
                  </Link>
                ) : (
                  o.status !== 'NUEVO' &&
                  o.status !== 'CANCELADO' && (
                    <button
                      type="button"
                      className={`${o.collected ? 'btn-primary' : 'btn-secondary'} text-base`}
                      onClick={() => setCharging({ order: o, clientId: crypto.randomUUID() })}
                    >
                      <Banknote className={ic} aria-hidden /> Cobrar en caja{' '}
                      {formatCents(o.chargeTotalCents)}
                    </button>
                  )
                )}
                {next && (
                  <button
                    type="button"
                    className="btn ml-auto px-3 text-base text-red-300 hover:bg-red-950"
                    onClick={() => setCancelling(o)}
                  >
                    <XCircle className={ic} aria-hidden /> Cancelar
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {charging && me && (
        <PaymentModal
          totalCents={charging.order.chargeTotalCents}
          title={`Cobrar pedido web #${charging.order.number}`}
          limitCents={me.restaurant.consumidorFinalLimitCents}
          submit={async (body) => {
            const r = await apiFetch<{ sale: { id: string; number: string }; changeCents: number }>(
              `/store-orders/${charging.order.id}/charge`,
              { method: 'POST', body: { clientId: charging.clientId, ...body } },
            );
            return {
              changeCents: r.changeCents,
              number: r.sale.number,
              printPath: `/tienda/venta/${r.sale.id}`,
            };
          }}
          onClose={() => setCharging(null)}
          onPaid={() => {
            setCharging(null);
            void list.reload();
          }}
        />
      )}
      {cancelling && (
        <CancelModal
          order={cancelling}
          onClose={() => setCancelling(null)}
          onDone={async () => {
            setCancelling(null);
            await list.reload();
          }}
        />
      )}
    </>
  );
}

function CancelModal({
  order,
  onClose,
  onDone,
}: {
  order: StoreOrderDto;
  onClose(): void;
  onDone(): Promise<void>;
}) {
  const action = useAction();
  const [reason, setReason] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await action.run(() =>
      apiFetch(`/store-orders/${order.id}/cancel`, { method: 'POST', body: { reason } }),
    );
    if (r) await onDone();
  }
  return (
    <Modal open title={`Cancelar pedido #${order.number}`} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-slate-300">
          El cliente verá el motivo en el enlace de su pedido.
          {order.status !== 'NUEVO' && ' Las prendas vuelven al stock.'}
        </p>
        <Field
          label="Motivo"
          hint="Ej.: no se recibió el pago, el cliente se arrepintió, sin stock."
        >
          {(id) => (
            <TextInput
              id={id}
              required
              minLength={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
        <ErrorText>{action.error}</ErrorText>
        <button type="submit" className="btn-primary" disabled={action.busy}>
          Cancelar pedido
        </button>
      </form>
    </Modal>
  );
}

import { Bike, ChefHat, MessageCircle, Package, ReceiptText, Truck, XCircle } from 'lucide-react';
import {
  type DriverDto,
  formatCents,
  nextWebOrderStatus,
  SocketEvents,
  WEB_ORDER_STAGE_LABELS,
  type WebOrderDto,
  type WebOrdersSummaryDto,
  whatsappNumber,
} from '@dogui/shared';
import { type FormEvent, useState } from 'react';
import { ProofPhotoLink } from '@/components/ProofPhoto';
import { Link } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { AppShell } from '@/components/AppShell';
import { EnableAlerts } from '@/components/EnableAlerts';
import { OnlinePauseControl } from '@/components/OnlinePauseControl';
import { ErrorText, Field, Modal, Select, TextInput } from '@/components/ui';
import { useAction, useApiGet } from '@/hooks/useApi';
import { useLiveReload } from '@/hooks/useLiveReload';
import { apiFetch } from '@/lib/api';
import { ic } from '@/lib/icon';

// La cocina avisa con eventos de pedidos: así «En preparación» pasa a «Listo» solo.
const LIVE = [
  SocketEvents.WEB_ORDERS_CHANGED,
  SocketEvents.ORDER_UPDATED,
  SocketEvents.TABLES_CHANGED,
] as const;
const when = (iso: string) =>
  new Date(iso).toLocaleString('es-EC', { dateStyle: 'short', timeStyle: 'short' });

const TONE: Record<string, string> = {
  RECIBIDO: 'bg-amber-500 text-slate-950',
  PREPARANDO: 'bg-sky-600 text-white',
  LISTO: 'bg-emerald-600 text-white',
  EN_CAMINO: 'bg-emerald-600 text-white',
  ENTREGADO: 'bg-slate-700 text-slate-200',
  CANCELADO: 'bg-red-900 text-red-100',
};

/** Pedidos de la carta online (domicilio y retiro): aceptar, asignar repartidor, entregar. */
export function PedidosOnlinePage() {
  const { me } = useAuth();
  // La foto del comprobante es privada: la ven caja y dueño.
  const canSeeProof = me?.user.role === 'CAJERO' || me?.user.role === 'DUENO';
  const [all, setAll] = useState(false);
  const list = useApiGet<WebOrderDto[]>(`/web-orders${all ? '?todos=1' : ''}`);
  const driverList = useApiGet<DriverDto[]>('/delivery/drivers');
  const drivers = driverList.data ?? [];
  const action = useAction();
  const [cancelling, setCancelling] = useState<WebOrderDto | null>(null);
  const summary = useApiGet<WebOrdersSummaryDto>('/web-orders/resumen');
  useLiveReload(LIVE, () => {
    void list.reload();
    void summary.reload();
  });

  async function run(path: string, body?: object) {
    if (await action.run(() => apiFetch<WebOrderDto>(path, { method: 'POST', body }))) {
      await list.reload();
    }
  }

  const orders = list.data ?? [];
  return (
    <AppShell title="Pedidos online">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-4 py-5">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="mr-auto text-2xl font-bold">Domicilio y retiro</h2>
          <EnableAlerts />
          <Link to="/delivery" className="btn-secondary text-base">
            <Bike className={ic} aria-hidden /> Delivery
          </Link>
          <button
            type="button"
            className="btn-secondary text-base"
            onClick={() => setAll((a) => !a)}
          >
            {all ? 'Ver solo los abiertos' : 'Ver todos'}
          </button>
        </div>
        {summary.data?.enabled && (
          <OnlinePauseControl pause={summary.data.pause} onChanged={() => void summary.reload()} />
        )}
        <ErrorText>{action.error ?? list.error}</ErrorText>
        {list.data && orders.length === 0 && (
          <p className="rounded-2xl bg-slate-900 p-6 text-center text-slate-400">
            {all ? 'Aún no hay pedidos online.' : 'No hay pedidos pendientes.'}
            {me?.user.role === 'DUENO' && (
              <>
                {' '}
                <Link to="/admin/pedidos-online" className="underline">
                  Configura los pedidos online
                </Link>
                .
              </>
            )}
          </p>
        )}
        <ul className="flex flex-col gap-3">
          {orders.map((o) => {
            const next = nextWebOrderStatus(o.status, o.delivery);
            const wa = whatsappNumber(o.phone);
            const open = o.status !== 'ENTREGADO' && o.status !== 'CANCELADO';
            const label =
              next === 'ACEPTADO'
                ? 'Aceptar y enviar a cocina'
                : next === 'ENVIADO'
                  ? o.driverId
                    ? 'Salió'
                    : 'Salió (sin repartidor)'
                  : next === 'ENTREGADO'
                    ? o.delivery === 'RETIRO'
                      ? 'Lo retiró'
                      : 'Entregado'
                    : null;
            return (
              <li
                key={o.id}
                className="flex flex-col gap-3 rounded-2xl bg-slate-900 p-4 ring-1 ring-slate-800"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xl font-extrabold">#{o.number}</span>
                  <span className={`rounded-full px-2.5 py-0.5 text-sm font-bold ${TONE[o.stage]}`}>
                    {o.stage === 'LISTO' && o.delivery === 'RETIRO'
                      ? 'Listo para retirar'
                      : WEB_ORDER_STAGE_LABELS[o.stage]}
                  </span>
                  {o.tableName && (
                    <span className="flex items-center gap-1 text-sm text-slate-400">
                      <ChefHat className="h-4 w-4" aria-hidden /> Pedido {o.orderNumber} ·{' '}
                      {o.tableName}
                    </span>
                  )}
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
                      ? `Domicilio${o.zoneName ? ` (${o.zoneName})` : ''}: ${o.address}`
                      : 'Retira en el local'}
                  </span>
                  {o.reference && <span>Ref.: {o.reference}</span>}
                  <span>{o.payment === 'TRANSFERENCIA' ? 'Transferencia' : 'Paga al recibir'}</span>
                </div>
                <ul className="divide-y divide-slate-800 rounded-xl bg-slate-950/60 px-3">
                  {o.items.map((i, k) => (
                    <li key={k} className="flex justify-between gap-3 py-2">
                      <span>
                        {i.quantity} × {i.dishName}
                        {i.options && <span className="text-slate-400"> ({i.options})</span>}
                        {i.notes && <span className="block text-sm text-amber-200">{i.notes}</span>}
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
                    {o.proofAt ? ` (${when(o.proofAt)})` : ''}. Revisa en tu banco que llegó antes
                    de confirmar.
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
                    El repartidor cobró {formatCents(o.totalCents)}: regístralo en caja (
                    {o.tableName}).
                  </p>
                )}
                {o.paid && (
                  <p className="text-sm font-semibold text-emerald-300">Cobrado en caja.</p>
                )}
                {o.delivery === 'ENVIO' && open && o.status !== 'NUEVO' && (
                  <label className="flex flex-wrap items-center gap-2 text-slate-300">
                    <Bike className={ic} aria-hidden />
                    <span className="font-semibold">Repartidor</span>
                    <Select
                      value={o.driverId ?? ''}
                      disabled={action.busy}
                      onChange={(e) =>
                        void run(`/web-orders/${o.id}/driver`, {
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
                    {drivers.length === 0 && me?.user.role === 'DUENO' && (
                      <Link to="/admin/usuarios" className="text-sm underline">
                        Crea un usuario «Repartidor»
                      </Link>
                    )}
                  </label>
                )}
                {o.delivery === 'ENVIO' && !open && o.driverName && (
                  <p className="text-sm text-slate-400">Repartidor: {o.driverName}</p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  {label && !(next === 'ENVIADO' && o.driverId && o.driverId !== me?.user.id) && (
                    <button
                      type="button"
                      className="btn-primary text-base"
                      disabled={action.busy}
                      onClick={() => void run(`/web-orders/${o.id}/advance`)}
                    >
                      {label}
                    </button>
                  )}
                  {next === 'ENVIADO' && o.driverId && o.driverId !== me?.user.id && (
                    <span className="text-sm text-slate-400">
                      {o.driverName} marca la salida desde su celular.
                    </span>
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
                  {open && (
                    <button
                      type="button"
                      className="btn ml-auto px-3 text-base text-red-300 hover:bg-red-950"
                      onClick={() => setCancelling(o)}
                    >
                      <XCircle className={ic} aria-hidden />{' '}
                      {o.status === 'NUEVO' ? 'Rechazar' : 'Cancelar'}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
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
    </AppShell>
  );
}

function CancelModal({
  order,
  onClose,
  onDone,
}: {
  order: WebOrderDto;
  onClose(): void;
  onDone(): Promise<void>;
}) {
  const action = useAction();
  const [reason, setReason] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await action.run(() =>
      apiFetch(`/web-orders/${order.id}/cancel`, { method: 'POST', body: { reason } }),
    );
    if (r) await onDone();
  }
  return (
    <Modal open title={`Cancelar pedido #${order.number}`} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-slate-300">
          El cliente verá el motivo en el enlace de su pedido.
          {order.status !== 'NUEVO' && ' Los platos se cancelan en cocina y se libera la mesa.'}
        </p>
        <Field label="Motivo" hint="Ej.: no hay repartidor, se agotó un plato, fuera de zona.">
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

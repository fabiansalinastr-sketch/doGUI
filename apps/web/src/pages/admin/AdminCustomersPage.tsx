import {
  plural,
  type CustomerExportDto,
  type CustomerPrivacyItemDto,
  type OnlineOrderExportDto,
  type OnlineOrderPersonDto,
} from '@dogui/shared';
import { Download, Search, Trash2 } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { ErrorText, Modal, TextInput } from '@/components/ui';
import { useAction, useApiGet } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';
import { customerExportToCsv, downloadText, onlineExportToCsv } from '@/lib/customerExport';
import { useAuth } from '@/auth/useAuth';
import { ic } from '@/lib/icon';

const ID_LABEL: Record<string, string> = {
  CEDULA: 'Cédula',
  RUC: 'RUC',
  TELEFONO: 'Teléfono',
  CONSUMIDOR_FINAL: 'Consumidor final',
};

/**
 * Privacidad de los clientes: el dueño busca a un cliente y atiende su solicitud de acceso
 * (exportar sus datos) o de eliminación (borrar sus datos personales).
 */
export function AdminCustomersPage() {
  const store = useAuth().me?.restaurant.businessType === 'TIENDA';
  const [term, setTerm] = useState('');
  const [draft, setDraft] = useState('');
  const customers = useApiGet<CustomerPrivacyItemDto[]>(`/customers?q=${encodeURIComponent(term)}`);
  const action = useAction();
  const [deleting, setDeleting] = useState<CustomerPrivacyItemDto | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const online = useApiGet<OnlineOrderPersonDto[]>(
    `/privacy/online-orders?q=${encodeURIComponent(term)}`,
  );
  const [deletingOnline, setDeletingOnline] = useState<OnlineOrderPersonDto | null>(null);

  async function exportOnline(p: OnlineOrderPersonDto, format: 'csv' | 'json') {
    setNotice(null);
    const data = await action.run(() =>
      apiFetch<OnlineOrderExportDto>(
        `/privacy/online-orders/export?phone=${encodeURIComponent(p.phone)}`,
      ),
    );
    if (!data) return;
    const base = `pedidos-online-${p.phone.slice(-4)}`;
    if (format === 'csv') downloadText(`${base}.csv`, onlineExportToCsv(data), 'text/csv');
    else downloadText(`${base}.json`, JSON.stringify(data, null, 2), 'application/json');
    setNotice('Archivo descargado. Entrégalo solo a la persona dueña de esos datos.');
  }

  async function confirmDeleteOnline() {
    if (!deletingOnline) return;
    const r = await action.run(() =>
      apiFetch<unknown>('/privacy/online-orders/anonymize', {
        method: 'POST',
        body: { phone: deletingOnline.phone },
      }),
    );
    if (r !== null && r !== undefined) {
      setDeletingOnline(null);
      setNotice('Listo: se borraron los datos personales de sus pedidos online.');
      await online.reload();
    }
  }

  function search(e: FormEvent) {
    e.preventDefault();
    setTerm(draft.trim());
  }

  async function exportData(c: CustomerPrivacyItemDto, format: 'csv' | 'json') {
    setNotice(null);
    const data = await action.run(() => apiFetch<CustomerExportDto>(`/customers/${c.id}/export`));
    if (!data) return;
    const base = `datos-cliente-${c.id.slice(0, 8)}`;
    if (format === 'csv') {
      downloadText(`${base}.csv`, customerExportToCsv(data), 'text/csv');
    } else {
      downloadText(`${base}.json`, JSON.stringify(data, null, 2), 'application/json');
    }
    setNotice('Archivo descargado. Entrégalo solo a la persona dueña de esos datos.');
  }

  async function confirmDelete() {
    if (!deleting) return;
    const r = await action.run(() =>
      apiFetch<{ invoicesCleaned: number }>(`/customers/${deleting.id}/anonymize`, {
        method: 'POST',
      }),
    );
    if (r) {
      setDeleting(null);
      setNotice('Listo: se borraron los datos personales de ese cliente.');
      await customers.reload();
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <div>
        <h2 className="text-2xl font-bold">Clientes · privacidad</h2>
        <p className="text-slate-400">
          Si un cliente pide ver o borrar sus datos, búscalo aquí. Exportar le entrega una copia;
          Eliminar borra su cédula, nombre, teléfono y correo.
        </p>
      </div>

      <form onSubmit={search} className="flex gap-2">
        <TextInput
          type="search"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Nombre, cédula/RUC, teléfono o correo"
          aria-label="Buscar cliente"
          className="flex-1"
        />
        <button type="submit" className="btn-primary">
          <Search className={ic} aria-hidden /> Buscar
        </button>
      </form>

      {notice && (
        <p
          role="status"
          className="rounded-xl bg-emerald-500/10 px-4 py-3 font-semibold text-emerald-300"
        >
          {notice}
        </p>
      )}
      <ErrorText>{customers.error ?? (deleting ? null : action.error)}</ErrorText>

      {customers.data?.length === 0 && (
        <p className="text-slate-400">No encontramos clientes con ese dato.</p>
      )}
      <ul className="flex flex-col gap-2">
        {customers.data?.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-slate-900 p-3">
            <div className="mr-auto min-w-0">
              <p className="truncate font-bold">
                {c.anonymized ? 'Datos eliminados' : (c.name ?? 'Sin nombre')}
              </p>
              <p className="truncate text-sm text-slate-400">
                {c.anonymized
                  ? `Cliente anonimizado · ${plural(c.invoicesCount, 'comprobante', 'comprobantes')}`
                  : [
                      c.idNumber ? `${ID_LABEL[c.idType] ?? c.idType} ${c.idNumber}` : null,
                      c.phone,
                      c.email,
                      plural(c.invoicesCount, 'comprobante', 'comprobantes'),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
              </p>
            </div>
            <button
              type="button"
              className="btn-secondary text-base"
              disabled={action.busy}
              onClick={() => void exportData(c, 'csv')}
            >
              <Download className={ic} aria-hidden /> Exportar
            </button>
            <button
              type="button"
              className="btn-secondary text-base"
              disabled={action.busy}
              onClick={() => void exportData(c, 'json')}
              title="Formato JSON (para pasar los datos a otro sistema)"
            >
              JSON
            </button>
            <button
              type="button"
              className="btn bg-red-700 text-base text-white hover:bg-red-600"
              disabled={c.anonymized || action.busy}
              onClick={() => {
                action.setError(null);
                setDeleting(c);
              }}
            >
              <Trash2 className={ic} aria-hidden /> Eliminar datos
            </button>
          </li>
        ))}
      </ul>

      <div className="mt-4">
        <h3 className="text-xl font-bold">Pedidos online</h3>
        <p className="text-slate-400">
          Personas que pidieron por {store ? 'la tienda online' : 'la carta o la tienda en línea'}{' '}
          (se agrupan por celular). Eliminar borra nombre, celular, correo, dirección, referencia y
          notas; se conservan fechas y montos. No se puede si tienen un pedido en curso.
        </p>
      </div>
      <ErrorText>{online.error}</ErrorText>
      {online.data?.length === 0 && (
        <p className="text-slate-400">Sin pedidos online para mostrar.</p>
      )}
      <ul className="flex flex-col gap-2">
        {online.data?.map((p) => (
          <li
            key={p.phone}
            className="flex flex-wrap items-center gap-3 rounded-2xl bg-slate-900 p-3"
          >
            <div className="mr-auto min-w-0">
              <p className="truncate font-bold">{p.name}</p>
              <p className="truncate text-sm text-slate-400">
                {p.phone} · {plural(p.ordersCount, 'pedido', 'pedidos')}
                {p.openCount > 0 ? ` · ${p.openCount} en curso` : ''}
              </p>
            </div>
            <button
              type="button"
              className="btn-secondary text-base"
              disabled={action.busy}
              onClick={() => void exportOnline(p, 'csv')}
            >
              <Download className={ic} aria-hidden /> Exportar
            </button>
            <button
              type="button"
              className="btn-secondary text-base"
              disabled={action.busy}
              onClick={() => void exportOnline(p, 'json')}
            >
              JSON
            </button>
            <button
              type="button"
              className="btn bg-red-700 text-base text-white hover:bg-red-600"
              disabled={p.openCount > 0 || action.busy}
              title={p.openCount > 0 ? 'Tiene pedidos en curso' : undefined}
              onClick={() => {
                action.setError(null);
                setDeletingOnline(p);
              }}
            >
              <Trash2 className={ic} aria-hidden /> Eliminar datos
            </button>
          </li>
        ))}
      </ul>

      <Modal
        open={deletingOnline !== null}
        title="Eliminar datos de pedidos online"
        onClose={() => setDeletingOnline(null)}
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setDeletingOnline(null)}>
              Cancelar
            </button>
            <button
              type="button"
              className="btn bg-red-700 text-white hover:bg-red-600"
              disabled={action.busy}
              onClick={() => void confirmDeleteOnline()}
            >
              Sí, eliminar
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p>
            Vas a borrar <strong>para siempre</strong> el nombre, celular, correo, dirección,
            referencia y notas de los pedidos online de <strong>{deletingOnline?.name}</strong> (
            {deletingOnline?.phone}). No se puede deshacer.
          </p>
          <ErrorText>{action.error}</ErrorText>
        </div>
      </Modal>

      <Modal
        open={deleting !== null}
        title="Eliminar datos del cliente"
        onClose={() => setDeleting(null)}
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setDeleting(null)}>
              Cancelar
            </button>
            <button
              type="button"
              className="btn bg-red-700 text-white hover:bg-red-600"
              disabled={action.busy}
              onClick={() => void confirmDelete()}
            >
              Sí, eliminar
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p>
            Vas a borrar <strong>para siempre</strong> la cédula/RUC, el nombre, el teléfono y el
            correo de <strong>{deleting?.name ?? 'este cliente'}</strong>. No se puede deshacer.
          </p>
          <p className="text-sm text-slate-400">
            Los comprobantes ya emitidos se conservan con el nombre y el documento del comprador,
            porque la ley tributaria obliga a guardarlos; a esos comprobantes se les quita el
            correo, el teléfono y el «a nombre de».
          </p>
          <ErrorText>{action.error}</ErrorText>
        </div>
      </Modal>
    </section>
  );
}

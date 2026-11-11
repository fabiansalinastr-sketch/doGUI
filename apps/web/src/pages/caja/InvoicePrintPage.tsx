import { Ban, Printer } from 'lucide-react';
import { formatCents, formatRate, type InvoiceDto, PAY_METHOD_LABELS } from '@dogui/shared';
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/auth/useAuth';
import { ProofPhotoLink } from '@/components/ProofPhoto';
import { errorMessage } from '@/hooks/useApi';
import { CreditNoteModal } from './CreditNoteModal';
import { apiFetch } from '@/lib/api';
import { ic } from '@/lib/icon';

function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat('es-EC', {
    timeZone: 'America/Guayaquil',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(iso));
}

const ID_LABEL: Record<string, string> = {
  CEDULA: 'C.I.',
  RUC: 'RUC',
  TELEFONO: 'Tel.',
  CONSUMIDOR_FINAL: 'C.I./RUC',
};

/**
 * Comprobante para impresora térmica de 80 mm (impresión del navegador). En pantalla se ve como
 * un ticket sobre fondo gris; al imprimir solo sale el ticket, en blanco y negro.
 */
export function InvoicePrintPage() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const [inv, setInv] = useState<InvoiceDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [annulling, setAnnulling] = useState(false);
  const { me } = useAuth();
  const isOwner = me?.user.role === 'DUENO';

  useEffect(() => {
    apiFetch<InvoiceDto>(`/invoices/${id}`)
      .then(setInv)
      .catch((e: unknown) => setError(errorMessage(e)));
  }, [id]);

  // ?imprimir=1 abre el diálogo de impresión apenas carga.
  useEffect(() => {
    if (!inv || params.get('imprimir') !== '1') return;
    // Abierto por "Imprimir al cobrar": la pestaña se cierra sola al terminar de imprimir.
    const close = () => {
      if (params.get('cerrar') === '1') window.close();
    };
    window.addEventListener('afterprint', close);
    const t = window.setTimeout(() => window.print(), 300);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('afterprint', close);
    };
  }, [inv, params]);

  if (error) return <p className="p-6 text-red-300">{error}</p>;
  if (!inv) return <p className="p-6 text-slate-400">Cargando comprobante…</p>;

  const t = inv.totals;
  const line = (label: string, cents: number, bold = false) => (
    <div className={`flex justify-between ${bold ? 'font-bold' : ''}`}>
      <span>{label}</span>
      <span>{formatCents(cents)}</span>
    </div>
  );
  const change = inv.payments.reduce((s, p) => s + (p.changeCents ?? 0), 0);
  const pct = formatRate;
  const r = inv.restaurant;
  const otherMain = r.mainAddress && r.mainAddress !== r.address ? r.mainAddress : null;

  return (
    <div className="receipt-page flex min-h-screen flex-col items-center gap-4 bg-slate-300 py-6 print:bg-white print:py-0">
      <div className="no-print flex gap-2">
        <button type="button" className="btn-primary" onClick={() => window.print()}>
          <Printer className={ic} aria-hidden /> Imprimir
        </button>
        <Link to="/caja/comprobantes" className="btn-secondary">
          Comprobantes
        </Link>
        {!inv.creditNote && isOwner && (
          <button type="button" className="btn-secondary" onClick={() => setAnnulling(true)}>
            <Ban className={ic} aria-hidden /> Anular
          </button>
        )}
      </div>
      {!inv.creditNote && !isOwner && (
        <p className="no-print max-w-sm text-center text-sm text-slate-700">
          Para anular este comprobante, el dueño debe ingresar con su PIN.
        </p>
      )}
      <CreditNoteModal
        open={annulling}
        invoice={inv}
        onClose={() => setAnnulling(false)}
        onDone={(creditNote) => {
          setAnnulling(false);
          setInv({ ...inv, creditNote });
        }}
      />

      <article className="receipt w-[80mm] bg-white p-[4mm] font-mono text-[11px] leading-snug text-black shadow-xl print:shadow-none">
        <header className="text-center">
          <p className="text-[14px] font-bold">{inv.restaurant.name}</p>
          {inv.restaurant.legalName && <p>{inv.restaurant.legalName}</p>}
          {inv.restaurant.ruc && <p>RUC {inv.restaurant.ruc}</p>}
          {otherMain && <p>Matriz: {otherMain}</p>}
          {r.address && (
            <p>
              {otherMain ? 'Local: ' : ''}
              {r.address}
            </p>
          )}
          {r.phone && <p>Tel. {r.phone}</p>}
          {r.specialTaxpayer && <p>Contribuyente especial Nº {r.specialTaxpayer}</p>}
          <p>OBLIGADO A LLEVAR CONTABILIDAD: {r.keepsAccounting ? 'SÍ' : 'NO'}</p>
          {r.regimeLegend && <p className="font-bold">{r.regimeLegend}</p>}
        </header>

        <hr className="my-2 border-dashed border-black" />
        <p className="text-center font-bold">COMPROBANTE DE VENTA</p>
        <p className="text-center">N.º {inv.number}</p>
        <p className="text-center text-[10px]">
          Documento sin validez tributaria (facturación simulada)
        </p>
        <hr className="my-2 border-dashed border-black" />

        <p>Fecha: {formatDateTime(inv.issuedAt)}</p>
        <p>
          {inv.tableName} · Pedido #{inv.orderNumber}
          {inv.partsCount > 1 ? ` · Parte ${inv.partNumber}/${inv.partsCount}` : ''}
        </p>
        <p>Cliente: {inv.customer.name}</p>
        {inv.customer.aNombreDe && <p>A nombre de: {inv.customer.aNombreDe}</p>}
        <p>
          {ID_LABEL[inv.customer.idType]}: {inv.customer.idNumber}
        </p>
        {inv.customer.email && <p>{inv.customer.email}</p>}

        <hr className="my-2 border-dashed border-black" />
        <div className="flex justify-between font-bold">
          <span>Cant. Detalle</span>
          <span>Total</span>
        </div>
        {inv.items.map((i) => (
          <div key={i.id} className="flex justify-between gap-2">
            <span>
              {i.quantity} {i.dishName}
              {i.options && <span className="block pl-3 text-[10px]">{i.options}</span>}
            </span>
            <span className="shrink-0">{formatCents(i.unitPriceCents * i.quantity)}</span>
          </div>
        ))}
        {inv.splitMode === 'IGUALES' && (
          <p className="mt-1 italic">Cuenta dividida en {inv.partsCount} partes iguales.</p>
        )}

        <hr className="my-2 border-dashed border-black" />
        {line('Consumo', t.grossCents)}
        {t.discountCents > 0 &&
          line(
            `Descuento${inv.discountReason ? ` (${inv.discountReason})` : ''}`,
            -t.discountCents,
          )}
        {t.byRate.map((g) => (
          <div key={`b${g.ivaRateBp}`}>{line(`Subtotal ${pct(g.ivaRateBp)}`, g.baseCents)}</div>
        ))}
        {t.byRate
          .filter((g) => g.ivaRateBp > 0)
          .map((g) => (
            <div key={`i${g.ivaRateBp}`}>{line(`IVA ${pct(g.ivaRateBp)}`, g.ivaCents)}</div>
          ))}
        {t.serviceCents > 0 && line(`Servicio ${pct(inv.serviceRateBp)}`, t.serviceCents)}
        <div className="mt-1 flex justify-between text-[14px] font-bold">
          <span>TOTAL</span>
          <span>{formatCents(t.totalCents)}</span>
        </div>

        <hr className="my-2 border-dashed border-black" />
        {inv.payments.map((p) => (
          <div key={p.id}>
            <div className="flex justify-between">
              <span>{PAY_METHOD_LABELS[p.method]}</span>
              <span>{formatCents(p.amountCents)}</span>
            </div>
            {p.method === 'EFECTIVO' &&
              p.receivedCents !== null &&
              p.receivedCents !== p.amountCents && (
                <div className="flex justify-between pl-2">
                  <span>Recibido</span>
                  <span>{formatCents(p.receivedCents)}</span>
                </div>
              )}
            {p.reference && <p className="pl-2">Ref. {p.reference}</p>}
            {p.payerName && <p className="pl-2">Titular: {p.payerName}</p>}
            {p.proofMediaId && (
              <p className="pl-2">
                <ProofPhotoLink id={p.proofMediaId} />
              </p>
            )}
          </div>
        ))}
        {change > 0 && line('Vuelto', change, true)}

        {inv.creditNote && (
          <>
            <hr className="my-2 border-dashed border-black" />
            <p className="text-center text-[14px] font-bold">*** ANULADO ***</p>
            <p className="text-center">Nota de crédito N.º {inv.creditNote.number}</p>
            <p>Fecha: {formatDateTime(inv.creditNote.createdAt)}</p>
            <p>Motivo: {inv.creditNote.reason}</p>
            {line(
              `Devuelto (${PAY_METHOD_LABELS[inv.creditNote.refundMethod].toLowerCase()})`,
              inv.creditNote.amountCents,
              true,
            )}
          </>
        )}

        <hr className="my-2 border-dashed border-black" />
        <p className="text-center">Atendido en caja por {inv.cashierName.split(' ')[0]}</p>
        <p className="text-center font-bold">¡Gracias por su visita!</p>
      </article>
    </div>
  );
}

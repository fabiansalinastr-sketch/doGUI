import { type FormEvent, useState } from 'react';
import {
  Download,
  FileKey2,
  FileText,
  Hash,
  Mail,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
  Upload,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  ELECTRONIC_STATUS_LABEL,
  formatCents,
  type ElectronicDocDto,
  type ElectronicDocStatus,
  type SriEnvironment,
  type SriSeriesDto,
  type SriSettingsDto,
} from '@dogui/shared';
import { ErrorText, Field, TextInput } from '@/components/ui';
import { useAction, useApiGet } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';
import { downloadText } from '@/lib/customerExport';
import { ic } from '@/lib/icon';

const ENVS: { value: SriEnvironment; label: string; hint: string }[] = [
  { value: 'APAGADO', label: 'Apagada', hint: 'Los comprobantes no se envían al SRI.' },
  {
    value: 'PRUEBAS',
    label: 'Pruebas',
    hint: 'Se envían al ambiente de pruebas del SRI: no tienen validez tributaria.',
  },
  {
    value: 'PRODUCCION',
    label: 'Producción',
    hint: 'Facturas electrónicas reales, con validez ante el SRI.',
  },
];

const STATUS_STYLE: Record<ElectronicDocStatus, string> = {
  PENDIENTE: 'bg-slate-700 text-slate-100',
  RECIBIDA: 'bg-sky-700 text-white',
  AUTORIZADO: 'bg-emerald-600 text-white',
  DEVUELTA: 'bg-red-600 text-white',
  NO_AUTORIZADO: 'bg-red-600 text-white',
  ERROR: 'bg-amber-500 text-slate-950',
};

const date = (iso: string) =>
  new Date(iso).toLocaleDateString('es-EC', { day: '2-digit', month: 'short', year: 'numeric' });

async function fileToBase64(f: File): Promise<string> {
  const bytes = new Uint8Array(await f.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

/** Facturación electrónica directa con el SRI: firma, ambiente y comprobantes enviados. */
export function AdminSriPage() {
  const s = useApiGet<SriSettingsDto>('/sri/settings');
  const [filter, setFilter] = useState<'todos' | 'problemas' | 'pendientes'>('todos');
  const docs = useApiGet<ElectronicDocDto[]>(`/sri/documents?filtro=${filter}`);
  const act = useAction();
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');

  if (!s.data)
    return s.error ? <ErrorText>{s.error}</ErrorText> : <p className="text-slate-400">Cargando…</p>;
  const d = s.data;
  const expiresSoon =
    d.cert?.expiresAt && new Date(d.cert.expiresAt).getTime() - Date.now() < 30 * 86400_000;

  async function upload() {
    if (!file || !password) return;
    const p12Base64 = await fileToBase64(file);
    const r = await act.run(() =>
      apiFetch<SriSettingsDto>('/sri/certificate', {
        method: 'PUT',
        body: { p12Base64, password },
      }),
    );
    if (r) {
      s.setData(r);
      setFile(null);
      setPassword('');
    }
  }

  async function setEnv(environment: SriEnvironment) {
    if (environment === 'PRODUCCION' && d.environment !== 'PRODUCCION') {
      const ok = window.confirm(
        'Desde ahora cada cobro emitirá una factura electrónica real ante el SRI. ¿Continuar?',
      );
      if (!ok) return;
    }
    const r = await act.run(() =>
      apiFetch<SriSettingsDto>('/sri/environment', { method: 'PUT', body: { environment } }),
    );
    if (r) s.setData(r);
  }

  async function removeCert() {
    if (!window.confirm('¿Quitar la firma? La facturación electrónica se apagará.')) return;
    const r = await act.run(() =>
      apiFetch<SriSettingsDto>('/sri/certificate', { method: 'DELETE' }),
    );
    if (r) s.setData(r);
  }

  async function retry(id: string) {
    await act.run(() => apiFetch(`/sri/documents/${id}/retry`, { method: 'POST' }));
    // El envío tarda unos segundos.
    setTimeout(() => {
      void docs.reload();
      void s.reload();
    }, 5000);
    void docs.reload();
  }

  async function xml(id: string) {
    const r = await act.run(() =>
      apiFetch<{ fileName: string; xml: string }>(`/sri/documents/${id}/xml`),
    );
    if (r) downloadText(r.fileName, r.xml, 'application/xml');
  }

  async function pdf(id: string) {
    const r = await act.run(() =>
      apiFetch<{ fileName: string; base64: string }>(`/sri/documents/${id}/pdf`),
    );
    if (!r) return;
    const bytes = Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = r.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function email(x: ElectronicDocDto) {
    const to = window.prompt('Correo del cliente', x.emailTo ?? '');
    if (to === null) return;
    const r = await act.run(() =>
      apiFetch<{ sent: true; to: string } | { sent: false; reason: string }>(
        `/sri/documents/${x.id}/email`,
        { method: 'POST', body: to.trim() ? { email: to.trim() } : {} },
      ),
    );
    if (!r) return;
    if (r.sent) void docs.reload();
    else act.setError(r.reason);
  }

  return (
    <>
      <section className="flex flex-col gap-4 rounded-2xl bg-slate-900 p-5">
        <h2 className="flex items-center gap-2 text-xl font-bold">
          <ShieldCheck className="h-6 w-6 text-brand-400" aria-hidden /> Facturación electrónica
        </h2>
        <p className="text-slate-300">
          Cada cobro se firma con tu firma electrónica y se envía al SRI. El cliente recibe su
          comprobante al instante; la autorización llega en segundos y queda registrada aquí.
          {d.mailConfigured
            ? ' Si el cliente deja su correo, le llega su factura con el XML autorizado.'
            : ''}
        </p>
        {!d.keyConfigured && (
          <p className="rounded-xl bg-amber-500/15 p-3 text-amber-200">
            El servidor aún no está preparado para guardar firmas. Pide a soporte que lo active.
          </p>
        )}
        {d.missing.length > 0 && (
          <p className="rounded-xl bg-amber-500/15 p-3 text-amber-200">
            Faltan datos del negocio: {d.missing.join(', ')}.{' '}
            <Link to="/admin/ajustes" className="font-bold underline">
              Completar en Ajustes
            </Link>
          </p>
        )}
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Ambiente">
          {ENVS.map((e) => (
            <button
              key={e.value}
              type="button"
              role="radio"
              aria-checked={d.environment === e.value}
              disabled={act.busy}
              onClick={() => void setEnv(e.value)}
              className={`flex flex-col items-start gap-1 rounded-xl p-4 text-left ring-1 ${
                d.environment === e.value
                  ? 'bg-slate-100/10 ring-2 ring-slate-200'
                  : 'bg-slate-800 ring-slate-700 hover:ring-slate-500'
              }`}
            >
              <span className="text-lg font-bold">{e.label}</span>
              <span className="text-sm text-slate-400">{e.hint}</span>
            </button>
          ))}
        </div>
        {d.environment === 'PRUEBAS' && (
          <p className="text-sm text-slate-400">
            Haz algunas ventas de prueba y revisa que salgan «Autorizado» abajo antes de pasar a
            Producción.
          </p>
        )}
        {act.error && <ErrorText>{act.error}</ErrorText>}
      </section>

      <section className="flex flex-col gap-4 rounded-2xl bg-slate-900 p-5">
        <h2 className="flex items-center gap-2 text-xl font-bold">
          <FileKey2 className="h-6 w-6 text-brand-400" aria-hidden /> Firma electrónica
        </h2>
        {d.cert ? (
          <div className="flex flex-col gap-1">
            <p className="text-lg font-semibold">{d.cert.subject}</p>
            {d.cert.expiresAt && (
              <p className={expiresSoon ? 'font-semibold text-amber-300' : 'text-slate-400'}>
                Vence el {date(d.cert.expiresAt)}
                {expiresSoon ? ' · renuévala pronto' : ''}
              </p>
            )}
            <button
              type="button"
              className="btn-secondary mt-2 self-start"
              disabled={act.busy}
              onClick={() => void removeCert()}
            >
              Quitar firma
            </button>
          </div>
        ) : (
          <p className="text-slate-400">
            Sube el archivo .p12 que te entregó la entidad certificadora (Banco Central, Security
            Data, ANF, etc.). Se guarda cifrado y solo se usa para firmar tus comprobantes.
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={d.cert ? 'Reemplazar por otro archivo .p12' : 'Archivo .p12'}>
            {(id) => (
              <input
                id={id}
                type="file"
                accept=".p12,.pfx,application/x-pkcs12"
                className="rounded-xl bg-slate-800 p-3 text-base text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-700 file:px-3 file:py-2 file:font-medium file:text-slate-100 hover:file:bg-slate-600"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            )}
          </Field>
          <Field label="Contraseña de la firma">
            {(id) => (
              <TextInput
                id={id}
                type="password"
                autoComplete="off"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            )}
          </Field>
        </div>
        <button
          type="button"
          className="btn-primary self-start"
          disabled={!file || !password || act.busy}
          onClick={() => void upload()}
        >
          <Upload className={ic} aria-hidden /> Guardar firma
        </button>
      </section>

      <SeriesSection series={d.series} onSaved={s.setData} />

      <section className="flex flex-col gap-3 rounded-2xl bg-slate-900 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-bold">Comprobantes enviados</h2>
          <button type="button" className="btn-secondary" onClick={() => void docs.reload()}>
            <RefreshCw className={ic} aria-hidden /> Actualizar
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['todos', 'Todos'],
              ['problemas', `Con problemas${d.problems ? ` (${d.problems})` : ''}`],
              ['pendientes', 'Por autorizar'],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              onClick={() => setFilter(v)}
              className={filter === v ? 'btn-selected' : 'btn-secondary'}
            >
              {label}
            </button>
          ))}
        </div>
        {docs.error && <ErrorText>{docs.error}</ErrorText>}
        {act.error && <ErrorText>{act.error}</ErrorText>}
        {docs.data?.length === 0 && (
          <p className="text-slate-400">
            {filter === 'todos'
              ? 'Aún no hay comprobantes electrónicos. Se crean al cobrar con la facturación activa.'
              : 'Nada por aquí.'}
          </p>
        )}
        <ul className="divide-y divide-slate-800">
          {docs.data?.map((x) => {
            const problem = ['DEVUELTA', 'NO_AUTORIZADO', 'ERROR'].includes(x.status);
            return (
              <li key={x.id} className="flex flex-col gap-2 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold tabular-nums">
                    {x.kind === 'FACTURA' ? 'Factura' : 'Nota de crédito'} {x.number}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-sm font-bold ${STATUS_STYLE[x.status]}`}
                  >
                    {ELECTRONIC_STATUS_LABEL[x.status]}
                  </span>
                  {x.environment === 'PRUEBAS' && (
                    <span className="rounded-full bg-slate-700 px-2.5 py-0.5 text-sm">Pruebas</span>
                  )}
                </div>
                <p className="text-slate-400">
                  {date(x.issuedAt)}
                  {x.customerName ? ` · ${x.customerName}` : ''}
                  {x.totalCents !== null ? ` · ${formatCents(x.totalCents)}` : ''}
                </p>
                {x.status !== 'AUTORIZADO' && x.messages.length > 0 && (
                  <ul className="flex flex-col gap-1 rounded-xl bg-slate-800 p-3 text-sm">
                    {x.messages.map((m, i) => (
                      <li key={i} className={problem ? 'text-red-200' : 'text-slate-300'}>
                        {problem && <TriangleAlert className="mr-1 inline h-4 w-4" aria-hidden />}
                        {m.identificador ? `[${m.identificador}] ` : ''}
                        {m.mensaje}
                        {m.informacionAdicional ? ` — ${m.informacionAdicional}` : ''}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex flex-wrap gap-2">
                  {problem && (
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={act.busy}
                      onClick={() => void retry(x.id)}
                    >
                      <RefreshCw className={ic} aria-hidden /> Reenviar
                    </button>
                  )}
                  {x.status !== 'PENDIENTE' && x.status !== 'ERROR' && (
                    <>
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={act.busy}
                        onClick={() => void pdf(x.id)}
                      >
                        <FileText className={ic} aria-hidden /> PDF
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        disabled={act.busy}
                        onClick={() => void xml(x.id)}
                      >
                        <Download className={ic} aria-hidden /> XML
                      </button>
                    </>
                  )}
                  {x.status === 'AUTORIZADO' && d.mailConfigured && (
                    <button
                      type="button"
                      className="btn-secondary"
                      disabled={act.busy}
                      onClick={() => void email(x)}
                    >
                      <Mail className={ic} aria-hidden />{' '}
                      {x.emailedAt ? 'Reenviar correo' : 'Enviar por correo'}
                    </button>
                  )}
                </div>
                {x.emailedAt && x.emailTo && (
                  <p className="text-sm text-emerald-300">Enviada por correo a {x.emailTo}</p>
                )}
                {!x.emailedAt && x.emailError && (
                  <p className="text-sm text-amber-300">
                    No se pudo enviar el correo{x.emailTo ? ` a ${x.emailTo}` : ''}.
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}

/**
 * Serie de los comprobantes: establecimiento y punto de emisión que asignó el SRI a este local, y
 * desde qué número sigue (por si el negocio ya facturaba con otro sistema).
 */
function SeriesSection({
  series,
  onSaved,
}: {
  series: SriSeriesDto;
  onSaved: (d: SriSettingsDto) => void;
}) {
  const act = useAction();
  const [form, setForm] = useState({
    establishment: series.establishment,
    emissionPoint: series.emissionPoint,
    nextInvoice: String(series.nextInvoice),
    nextCreditNote: String(series.nextCreditNote),
  });
  const [saved, setSaved] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => {
    setSaved(false);
    setForm((f) => ({ ...f, [k]: e.target.value.replace(/\D/g, '') }));
  };
  const changed =
    form.establishment !== series.establishment ||
    form.emissionPoint !== series.emissionPoint ||
    Number(form.nextInvoice) !== series.nextInvoice ||
    Number(form.nextCreditNote) !== series.nextCreditNote;
  const preview = `${form.establishment.padStart(3, '0')}-${form.emissionPoint.padStart(3, '0')}-${(
    form.nextInvoice || '1'
  ).padStart(9, '0')}`;

  async function save(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() =>
      apiFetch<SriSettingsDto>('/sri/series', {
        method: 'PUT',
        body: {
          establishment: form.establishment.padStart(3, '0'),
          emissionPoint: form.emissionPoint.padStart(3, '0'),
          nextInvoice: Number(form.nextInvoice),
          nextCreditNote: Number(form.nextCreditNote),
        },
      }),
    );
    if (r) {
      onSaved(r);
      setForm({
        establishment: r.series.establishment,
        emissionPoint: r.series.emissionPoint,
        nextInvoice: String(r.series.nextInvoice),
        nextCreditNote: String(r.series.nextCreditNote),
      });
      setSaved(true);
    }
  }

  return (
    <form
      onSubmit={(e) => void save(e)}
      className="flex flex-col gap-4 rounded-2xl bg-slate-900 p-5"
    >
      <h2 className="flex items-center gap-2 text-xl font-bold">
        <Hash className="h-6 w-6 text-brand-400" aria-hidden /> Numeración de comprobantes
      </h2>
      <p className="text-slate-300">
        Usa el establecimiento y el punto de emisión que el SRI le asignó a este local. Si tienes
        varios locales con el mismo RUC, cada uno lleva el suyo (001 la matriz, 002 la primera
        sucursal…). Si ya facturabas con otro sistema, pon el número que sigue.
      </p>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Establecimiento">
          {(id) => (
            <TextInput
              id={id}
              inputMode="numeric"
              maxLength={3}
              placeholder="001"
              value={form.establishment}
              onChange={set('establishment')}
            />
          )}
        </Field>
        <Field label="Punto de emisión">
          {(id) => (
            <TextInput
              id={id}
              inputMode="numeric"
              maxLength={3}
              placeholder="001"
              value={form.emissionPoint}
              onChange={set('emissionPoint')}
            />
          )}
        </Field>
        <Field label="Próxima factura">
          {(id) => (
            <TextInput
              id={id}
              inputMode="numeric"
              maxLength={9}
              value={form.nextInvoice}
              onChange={set('nextInvoice')}
            />
          )}
        </Field>
        <Field label="Próxima nota de crédito">
          {(id) => (
            <TextInput
              id={id}
              inputMode="numeric"
              maxLength={9}
              value={form.nextCreditNote}
              onChange={set('nextCreditNote')}
            />
          )}
        </Field>
      </div>
      <p className="text-sm text-slate-400">
        La próxima factura saldrá con el número <span className="font-semibold">{preview}</span>.
      </p>
      {act.error && <ErrorText>{act.error}</ErrorText>}
      {saved && !changed && <p className="font-semibold text-emerald-400">Numeración guardada.</p>}
      <button
        type="submit"
        className="btn-primary self-start"
        disabled={
          !changed ||
          act.busy ||
          !form.establishment ||
          !form.emissionPoint ||
          !Number(form.nextInvoice) ||
          !Number(form.nextCreditNote)
        }
      >
        Guardar numeración
      </button>
    </form>
  );
}

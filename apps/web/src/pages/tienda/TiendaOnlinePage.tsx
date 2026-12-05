import { Copy, ExternalLink, Printer } from 'lucide-react';
import {
  parseToCents,
  type RestaurantSettingsDto,
  type StoreOnlineSettingsDto,
  type WeekHours,
} from '@dogui/shared';
import QRCode from 'qrcode';
import { QrWithLogo } from '@/components/QrWithLogo';
import { type FormEvent, useEffect, useState } from 'react';
import { DeliveryZonesEditor } from '@/components/DeliveryZonesEditor';
import { HoursEditor } from '@/components/HoursEditor';
import { ErrorText, Field, TextArea, TextInput, Toggle } from '@/components/ui';
import { useAction, useApiGet } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';
import { ic } from '@/lib/icon';

const money = (c: number) => (c / 100).toFixed(2).replace('.', ',');

/**
 * Ajustes de la tienda online: abrirla, cómo se entrega y se paga, y el enlace con su QR para
 * imprimir (vitrina, mostrador, bolsas, redes).
 */
/** Textos que cambian entre la tienda online y los pedidos online del restaurante. */
const TEXT = {
  TIENDA: {
    title: 'Tienda online',
    path: '/t/',
    closed:
      'Cerrada, el enlace y el QR muestran «Tienda no disponible». Los productos se ocultan uno por uno al editarlos.',
    place: 'la tienda',
    whatsapp: 'WhatsApp de la tienda',
    qrTitle: 'Compra desde tu celular',
    qrText: 'Escanea y mira tallas, colores y precios',
  },
  RESTAURANTE: {
    title: 'Pedidos online',
    path: '/pedir/',
    closed:
      'Cerrada, el enlace muestra «no recibe pedidos». La carta es la misma del salón: los platos agotados no se pueden pedir.',
    place: 'el local',
    whatsapp: 'WhatsApp del local',
    qrTitle: 'Pide a domicilio',
    qrText: 'Escanea, elige tus platos y te lo llevamos',
  },
} as const;

export function TiendaOnlinePage({ kind = 'TIENDA' }: { kind?: 'TIENDA' | 'RESTAURANTE' }) {
  const t = TEXT[kind];
  const s = useApiGet<StoreOnlineSettingsDto>('/store-online');
  // Logo del negocio (Ajustes) para ponerlo al centro del QR.
  const logo = useApiGet<RestaurantSettingsDto>('/restaurant/settings').data?.logoUrl;
  const action = useAction();
  const [form, setForm] = useState<{
    online: boolean;
    retiro: boolean;
    envio: boolean;
    envio$: string;
    min$: string;
    free$: string;
    hours: WeekHours | null;
    etaMin: string;
    etaMax: string;
    whatsapp: string;
    pagoInfo: string;
    apartar: boolean;
    apartarDias: string;
  } | null>(null);
  const [saved, setSaved] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!s.data) return;
    setForm({
      online: s.data.online,
      retiro: s.data.retiro,
      envio: s.data.envio,
      envio$: money(s.data.envioCents),
      min$: s.data.envioMinCents ? money(s.data.envioMinCents) : '',
      free$: s.data.envioGratisDesdeCents ? money(s.data.envioGratisDesdeCents) : '',
      hours: s.data.hours,
      etaMin: s.data.etaMin ? String(s.data.etaMin) : '',
      etaMax: s.data.etaMax ? String(s.data.etaMax) : '',
      whatsapp: s.data.whatsapp ?? '',
      pagoInfo: s.data.pagoInfo ?? '',
      apartar: s.data.apartar,
      apartarDias: String(s.data.apartarDias),
    });
  }, [s.data]);

  const url = s.data ? `${window.location.origin}${t.path}${s.data.slug}` : '';
  useEffect(() => {
    if (!url) return;
    // Nivel alto: el logo al centro no impide leerlo.
    void QRCode.toDataURL(url, { errorCorrectionLevel: 'H', margin: 1, width: 720 }).then(setQr);
  }, [url]);

  if (!form || !s.data) return <p className="text-slate-400">{s.error ?? 'Cargando…'}</p>;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    const envioCents = parseToCents(form.envio$);
    if (form.envio && (envioCents === null || envioCents < 0)) {
      action.setError('Escribe el costo del envío, por ejemplo 3,00.');
      return;
    }
    const minCents = form.min$.trim() ? parseToCents(form.min$) : 0;
    const freeCents = form.free$.trim() ? parseToCents(form.free$) : null;
    if (minCents === null || minCents < 0) {
      action.setError('Escribe la compra mínima, por ejemplo 10,00, o déjala vacía.');
      return;
    }
    if (form.free$.trim() && (freeCents === null || freeCents <= 0)) {
      action.setError(
        'Escribe desde cuánto es gratis el envío, por ejemplo 50,00, o déjalo vacío.',
      );
      return;
    }
    const store = kind === 'TIENDA';
    const dias = Number(form.apartarDias);
    if (store && form.apartar && !(Number.isInteger(dias) && dias >= 1 && dias <= 30)) {
      action.setError('Escribe cuántos días guardas las prendas apartadas (de 1 a 30).');
      return;
    }
    setSaved(false);
    const r = await action.run(() =>
      apiFetch<StoreOnlineSettingsDto>('/store-online', {
        method: 'PATCH',
        body: {
          online: form.online,
          retiro: form.retiro,
          envio: form.envio,
          envioCents: envioCents ?? 0,
          envioMinCents: minCents,
          envioGratisDesdeCents: freeCents,
          hours: form.hours,
          etaMin: form.etaMin.trim() ? Number(form.etaMin) : null,
          etaMax: form.etaMax.trim() ? Number(form.etaMax) : null,
          whatsapp: form.whatsapp.trim() || null,
          pagoInfo: form.pagoInfo.trim() || null,
          ...(store
            ? { apartar: form.apartar, ...(form.apartar ? { apartarDias: dias } : {}) }
            : {}),
        },
      }),
    );
    if (r) {
      s.setData(r);
      setSaved(true);
    }
  }

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => {
    setSaved(false);
    setForm({ ...form, [k]: v });
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <form onSubmit={save} className="flex flex-col gap-5 rounded-2xl bg-slate-900 p-5">
        <h2 className="text-2xl font-bold">{t.title}</h2>
        <div className="flex flex-col gap-1.5">
          <span className="font-semibold">¿Está abierta?</span>
          <Toggle
            checked={form.online}
            onChange={(v) => set('online', v)}
            label={`${t.title}: abierta`}
            onLabel="Abierta"
            offLabel="Cerrada"
          />
          <span className="text-sm text-slate-400">{t.closed}</span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <span className="font-semibold">Retiro en {t.place}</span>
            <Toggle
              checked={form.retiro}
              onChange={(v) => set('retiro', v)}
              label={`Retiro en ${t.place}`}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="font-semibold">Envío a domicilio</span>
            <Toggle
              checked={form.envio}
              onChange={(v) => set('envio', v)}
              label="Envío a domicilio"
            />
          </div>
        </div>
        {kind === 'TIENDA' && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <span className="font-semibold">Apartar desde la tienda online</span>
              <Toggle
                checked={form.apartar}
                onChange={(v) => set('apartar', v)}
                label="Apartar desde la tienda online"
              />
              <span className="text-sm text-slate-400">
                El cliente separa prendas sin pagar y te llega a «Apartados → Por confirmar». Al
                confirmarlo salen del stock; paga al retirar.
              </span>
            </div>
            {form.apartar && (
              <Field label="Días que guardas las prendas" hint="De 1 a 30 días.">
                {(id) => (
                  <TextInput
                    id={id}
                    inputMode="numeric"
                    value={form.apartarDias}
                    onChange={(e) => set('apartarDias', e.target.value.replace(/\D/g, ''))}
                    className="max-w-[8rem]"
                  />
                )}
              </Field>
            )}
          </div>
        )}
        {form.envio && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Envío sin zonas (USD)" hint="Se cobra si no creas zonas abajo.">
              {(id) => (
                <TextInput
                  id={id}
                  inputMode="decimal"
                  value={form.envio$}
                  onChange={(e) => set('envio$', e.target.value)}
                />
              )}
            </Field>
            <Field label="Compra mínima (USD)" hint="Para pedir envío. Vacío: sin mínimo.">
              {(id) => (
                <TextInput
                  id={id}
                  inputMode="decimal"
                  placeholder="Sin mínimo"
                  value={form.min$}
                  onChange={(e) => set('min$', e.target.value)}
                />
              )}
            </Field>
            <Field label="Envío gratis desde (USD)" hint="Vacío: el envío siempre se cobra.">
              {(id) => (
                <TextInput
                  id={id}
                  inputMode="decimal"
                  placeholder="Nunca"
                  value={form.free$}
                  onChange={(e) => set('free$', e.target.value)}
                />
              )}
            </Field>
          </div>
        )}
        <HoursEditor value={form.hours} onChange={(v) => set('hours', v)} />
        <div className="grid grid-cols-2 gap-4 sm:max-w-md">
          <Field label="Tiempo estimado: desde (min)" hint="Lo ve el cliente al pedir.">
            {(id) => (
              <TextInput
                id={id}
                inputMode="numeric"
                placeholder="35"
                value={form.etaMin}
                onChange={(e) => set('etaMin', e.target.value.replace(/\D/g, ''))}
              />
            )}
          </Field>
          <Field label="Hasta (min)" hint="Vacío: un solo valor.">
            {(id) => (
              <TextInput
                id={id}
                inputMode="numeric"
                placeholder="45"
                value={form.etaMax}
                onChange={(e) => set('etaMax', e.target.value.replace(/\D/g, ''))}
              />
            )}
          </Field>
        </div>
        <Field
          label={t.whatsapp}
          hint="Celular de Ecuador. Los clientes te escriben con su número de pedido."
        >
          {(id) => (
            <TextInput
              id={id}
              inputMode="tel"
              placeholder="0991234567"
              value={form.whatsapp}
              onChange={(e) => set('whatsapp', e.target.value)}
              className="max-w-xs"
            />
          )}
        </Field>
        <Field
          label="Datos para transferencias"
          hint="Banco, tipo y número de cuenta, titular y cédula/RUC. Se muestran al cliente que elige transferencia."
        >
          {(id) => (
            <TextArea
              id={id}
              value={form.pagoInfo}
              onChange={(e) => set('pagoInfo', e.target.value)}
              placeholder={
                'Banco Pichincha · Ahorros 2200000000\nTitular: Nombre Apellido · C.I. 0900000000'
              }
            />
          )}
        </Field>
        <ErrorText>{action.error}</ErrorText>
        <div className="flex items-center gap-3">
          <button type="submit" className="btn-primary" disabled={action.busy}>
            {action.busy ? 'Guardando…' : 'Guardar'}
          </button>
          {saved && <span className="font-semibold text-emerald-300">Guardado.</span>}
        </div>
      </form>
      {s.data.envio && <DeliveryZonesEditor className="lg:col-start-1" />}

      <aside className="flex flex-col gap-3 self-start rounded-2xl bg-slate-900 p-5 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <h3 className="text-xl font-bold">Enlace y QR</h3>
        <p className="break-all font-mono text-sm text-slate-300">{url}</p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-secondary text-base"
            onClick={() => {
              void navigator.clipboard?.writeText(url).then(() => setCopied(true));
            }}
          >
            <Copy className={ic} aria-hidden /> {copied ? 'Copiado' : 'Copiar'}
          </button>
          <a href={url} target="_blank" rel="noreferrer" className="btn-secondary text-base">
            <ExternalLink className={ic} aria-hidden /> Abrir
          </a>
        </div>
        {qr && (
          <div className="tienda-qr flex flex-col items-center gap-2 rounded-2xl bg-white p-4 text-center text-slate-900">
            <p className="text-lg font-extrabold">{t.qrTitle}</p>
            <QrWithLogo
              src={qr}
              logo={logo}
              alt={`Código QR: ${t.title}`}
              className="w-full max-w-[260px]"
            />
            <p className="text-sm font-semibold">{t.qrText}</p>
          </div>
        )}
        <button
          type="button"
          className="btn-primary text-base"
          onClick={() => {
            // Solo sale el cartel del QR (ver «imprimir-qr» en index.css).
            document.body.classList.add('imprimir-qr');
            window.addEventListener(
              'afterprint',
              () => document.body.classList.remove('imprimir-qr'),
              { once: true },
            );
            window.print();
          }}
          disabled={!qr}
        >
          <Printer className={ic} aria-hidden /> Imprimir el QR
        </button>
        {!s.data.online && (
          <p className="text-sm text-amber-300">Está cerrada: ábrela para que el QR funcione.</p>
        )}
      </aside>
    </div>
  );
}

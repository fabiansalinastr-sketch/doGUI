import { ArrowLeft, Printer, RefreshCw, TriangleAlert } from 'lucide-react';
import { cartaStyleVars, type RestaurantSettingsDto, type TableQrListDto } from '@dogui/shared';
import QRCode from 'qrcode';
import { QrWithLogo } from '@/components/QrWithLogo';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ErrorText } from '@/components/ui';
import { useAction, useApiGet } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';
import { ic } from '@/lib/icon';

const isLocalHost = (url: string) =>
  /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(url);

/**
 * Carteles con el QR de cada mesa, listos para imprimir (4 por hoja A4). El cliente escanea y
 * se abre la carta de su mesa en el celular.
 */
export function QrPostersPage() {
  const qr = useApiGet<TableQrListDto>('/tables/qr');
  const settings = useApiGet<RestaurantSettingsDto>('/restaurant/settings');
  const action = useAction();
  const [base, setBase] = useState('');
  const [images, setImages] = useState<Record<string, string>>({});

  // Dirección que abren los celulares: la del servidor (https://<IP>) o la de esta pantalla.
  useEffect(() => {
    if (qr.data && !base) setBase(qr.data.publicUrl ?? window.location.origin);
  }, [qr.data, base]);

  const cleanBase = base.trim().replace(/\/+$/, '');
  useEffect(() => {
    if (!qr.data || !cleanBase) return;
    let cancelled = false;
    void Promise.all(
      qr.data.tables.map(async (t) => [
        t.tableId,
        await QRCode.toDataURL(`${cleanBase}/m/${t.token}`, {
          // Nivel alto: el logo al centro no impide leerlo.
          errorCorrectionLevel: 'H',
          margin: 1,
          width: 640,
          color: { dark: '#0b1020', light: '#ffffff' },
        }),
      ]),
    ).then((pairs) => {
      if (!cancelled) setImages(Object.fromEntries(pairs));
    });
    return () => {
      cancelled = true;
    };
  }, [qr.data, cleanBase]);

  async function regenerate(tableId: string, name: string) {
    if (
      !window.confirm(
        `¿Cambiar el QR de ${name}? El cartel impreso de esa mesa dejará de funcionar.`,
      )
    )
      return;
    if (
      await action.run(() =>
        apiFetch(`/tables/${tableId}/qr/regenerate`, { method: 'POST' }).then(() => true),
      )
    )
      await qr.reload();
  }

  const name = settings.data?.name ?? '';
  const logo = settings.data?.logoUrl ?? null;
  // Mismo estilo, color y logo que la carta del cliente.
  const styleVars = cartaStyleVars(
    settings.data?.cartaStyle,
    settings.data?.cartaColor,
  ) as React.CSSProperties;
  return (
    <div className="min-h-screen bg-slate-200 print:bg-white">
      <div className="no-print mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6 text-slate-900">
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/admin/mesas" className="btn bg-white text-slate-900 hover:bg-slate-100">
            <ArrowLeft className={ic} aria-hidden /> Mesas
          </Link>
          <h1 className="mr-auto text-2xl font-extrabold">Carteles QR de las mesas</h1>
          <button
            type="button"
            className="btn-primary"
            disabled={!qr.data || qr.data.tables.length === 0}
            onClick={() => window.print()}
          >
            <Printer className={ic} aria-hidden /> Imprimir
          </button>
        </div>
        <label className="flex flex-col gap-1">
          <span className="font-bold">Dirección que abren los celulares</span>
          <input
            className="h-12 rounded-xl border border-slate-300 bg-white px-3 text-base"
            value={base}
            onChange={(e) => setBase(e.target.value)}
          />
          <span className="text-sm text-slate-600">
            Es la IP de la computadora de doGui en el Wi-Fi del local (la muestra configurar.ps1).
            Si cambias de red o de IP, vuelve a imprimir.
          </span>
        </label>
        {cleanBase && isLocalHost(cleanBase) && (
          <p className="flex items-start gap-2 rounded-xl bg-amber-100 p-3 font-semibold text-amber-900">
            <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            «localhost» solo funciona en esta computadora: los celulares no podrán abrirlo. Escribe
            la IP, por ejemplo https://192.168.1.25
          </p>
        )}
        <p className="text-slate-700">
          Cada mesa tiene su propio código. Si alguien se lleva una foto del QR y lo usa desde
          fuera, cámbialo con <RefreshCw className="inline h-4 w-4" aria-hidden /> y vuelve a
          imprimir solo ese cartel.
        </p>
        <ErrorText>{qr.error ?? action.error}</ErrorText>
        {qr.data?.tables.length === 0 && (
          <p className="font-semibold">Primero crea las mesas en Administrar → Mesas.</p>
        )}
      </div>

      <div className="qr-sheet mx-auto grid max-w-4xl grid-cols-1 gap-4 px-4 pb-10 sm:grid-cols-2 print:max-w-none print:grid-cols-2 print:gap-0 print:p-0">
        {qr.data?.tables.map((t) => (
          <article
            key={t.tableId}
            style={styleVars}
            className="qr-card relative flex flex-col items-center rounded-3xl bg-carta-bg p-6 text-center text-carta-text shadow-xl print:rounded-none print:shadow-none"
          >
            <button
              type="button"
              className="no-print absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-carta-line/10"
              onClick={() => void regenerate(t.tableId, t.tableName)}
              aria-label={`Cambiar el QR de ${t.tableName}`}
              title="Cambiar el QR"
            >
              <RefreshCw className="h-5 w-5" aria-hidden />
            </button>
            {logo && (
              <img
                src={logo}
                alt=""
                className="mb-2 h-14 w-14 rounded-2xl object-cover"
                referrerPolicy="no-referrer"
              />
            )}
            <p className="text-sm font-extrabold uppercase tracking-[0.2em] text-carta-accent-text">
              {t.tableName}
            </p>
            <p className="carta-heading mt-1 text-2xl font-extrabold leading-tight">{name}</p>
            <div className="mt-4 rounded-2xl bg-white p-3">
              {images[t.tableId] ? (
                <QrWithLogo
                  src={images[t.tableId]!}
                  logo={logo}
                  alt={`QR de ${t.tableName}`}
                  className="h-52 w-52"
                />
              ) : (
                <div className="h-52 w-52" />
              )}
            </div>
            <p className="mt-4 text-xl font-extrabold">Escanea y mira la carta</p>
            <p className="mt-1 text-sm text-carta-muted">
              Pide desde tu celular, llama al mesero o pide la cuenta.
            </p>
          </article>
        ))}
      </div>
    </div>
  );
}

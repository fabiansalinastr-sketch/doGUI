import { Check } from 'lucide-react';
import {
  formatCents,
  parseToCents,
  QR_MODE_LABELS,
  QrMode,
  type RestaurantSettingsDto,
  TAX_REGIME_LABELS,
  TaxRegime,
} from '@dogui/shared';
import { type FormEvent, useEffect, useState } from 'react';
import { AppThemePicker } from '@/components/AppThemePicker';
import { useAuth } from '@/auth/useAuth';
import { CartaStylePicker } from '@/components/CartaStylePicker';
import { ErrorText, Field, Select, TextInput, Toggle } from '@/components/ui';
import { useAction, useApiGet } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';
import { ic } from '@/lib/icon';

/** "15" → 1500, "12,5" → 1250 (puntos básicos). */
function percentToBp(s: string): number | null {
  const cents = parseToCents(s);
  return cents === null ? null : cents;
}

const bpToPercent = (bp: number) => (bp / 100).toString().replace('.', ',');

interface Form {
  name: string;
  legalName: string;
  ruc: string;
  address: string;
  phone: string;
  iva: string;
  pricesIncludeIva: boolean;
  serviceEnabled: boolean;
  serviceOnTakeaway: boolean;
  service: string;
  kitchenAlertMinutes: string;
  autoLockMinutes: string;
  consumidorFinalLimit: string;
  taxRegime: TaxRegime;
  keepsAccounting: boolean;
  specialTaxpayer: string;
  mainAddress: string;
  qrMode: QrMode;
  cartaNotes: boolean;
  cartaGame: boolean;
  cartaStyle: string;
  cartaColor: string;
  logoUrl: string;
  appTheme: string;
  appBrand: boolean;
}

const toForm = (s: RestaurantSettingsDto): Form => ({
  name: s.name,
  legalName: s.legalName ?? '',
  ruc: s.ruc ?? '',
  address: s.address ?? '',
  phone: s.phone ?? '',
  iva: bpToPercent(s.ivaRateBp),
  pricesIncludeIva: s.pricesIncludeIva,
  serviceEnabled: s.serviceEnabled,
  serviceOnTakeaway: s.serviceOnTakeaway,
  service: bpToPercent(s.serviceRateBp),
  kitchenAlertMinutes: String(s.kitchenAlertMinutes),
  autoLockMinutes: String(s.autoLockMinutes),
  consumidorFinalLimit: (s.consumidorFinalLimitCents / 100).toFixed(2).replace('.', ','),
  taxRegime: s.taxRegime,
  keepsAccounting: s.keepsAccounting,
  specialTaxpayer: s.specialTaxpayer ?? '',
  mainAddress: s.mainAddress ?? '',
  qrMode: s.qrMode,
  cartaNotes: s.cartaNotes,
  cartaGame: s.cartaGame,
  cartaStyle: s.cartaStyle,
  cartaColor: s.cartaColor ?? '',
  logoUrl: s.logoUrl ?? '',
  appTheme: s.appTheme,
  appBrand: s.appBrand,
});

export function AdminSettingsPage() {
  const settings = useApiGet<RestaurantSettingsDto>('/restaurant/settings');
  const action = useAction();
  const [form, setForm] = useState<Form | null>(null);
  const store = useAuth().me?.restaurant.businessType === 'TIENDA';
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (settings.data) setForm(toForm(settings.data));
  }, [settings.data]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    setSaved(false);
    const ivaRateBp = percentToBp(form.iva);
    const serviceRateBp = percentToBp(form.service);
    const limit = parseToCents(form.consumidorFinalLimit);
    if (ivaRateBp === null || serviceRateBp === null || limit === null) {
      action.setError('Revisa los porcentajes y el límite: usa números como 15 o 12,5.');
      return;
    }
    const r = await action.run(() =>
      apiFetch<RestaurantSettingsDto>('/restaurant/settings', {
        method: 'PATCH',
        body: {
          name: form.name,
          legalName: form.legalName,
          ruc: form.ruc,
          address: form.address,
          phone: form.phone,
          ivaRateBp,
          pricesIncludeIva: form.pricesIncludeIva,
          serviceEnabled: form.serviceEnabled,
          serviceOnTakeaway: form.serviceOnTakeaway,
          serviceRateBp,
          kitchenAlertMinutes: Number(form.kitchenAlertMinutes),
          autoLockMinutes: Number(form.autoLockMinutes),
          consumidorFinalLimitCents: limit,
          taxRegime: form.taxRegime,
          keepsAccounting: form.keepsAccounting,
          specialTaxpayer: form.specialTaxpayer.trim() || null,
          mainAddress: form.mainAddress.trim() || null,
          qrMode: form.qrMode,
          cartaNotes: form.cartaNotes,
          cartaGame: form.cartaGame,
          cartaStyle: form.cartaStyle,
          cartaColor: form.cartaColor || null,
          logoUrl: form.logoUrl.trim() || null,
          appTheme: form.appTheme,
          // Sin color de marca no hay nada que aplicar: queda el naranja de doGui.
          appBrand: form.appBrand && !!form.cartaColor,
        },
      }),
    );
    if (r) {
      settings.setData(r);
      setSaved(true);
    }
  }

  if (!form) return <p className="text-slate-400">{settings.error ?? 'Cargando…'}</p>;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setSaved(false);
    setForm({ ...form, [k]: v });
  };

  return (
    <form onSubmit={save} className="flex flex-col gap-6">
      <section className="flex flex-col gap-4 rounded-2xl bg-slate-900 p-5">
        <h2 className="text-xl font-bold">
          {store ? 'Datos de la tienda' : 'Datos del restaurante'}
        </h2>
        <Field label="Nombre comercial">
          {(id) => (
            <TextInput
              id={id}
              required
              value={form.name}
              onChange={(e) => set('name', e.target.value)}
            />
          )}
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Razón social">
            {(id) => (
              <TextInput
                id={id}
                value={form.legalName}
                onChange={(e) => set('legalName', e.target.value)}
              />
            )}
          </Field>
          <Field label="RUC">
            {(id) => (
              <TextInput
                id={id}
                inputMode="numeric"
                maxLength={13}
                value={form.ruc}
                onChange={(e) => set('ruc', e.target.value.replace(/\D/g, ''))}
              />
            )}
          </Field>
          <Field label="Dirección">
            {(id) => (
              <TextInput
                id={id}
                value={form.address}
                onChange={(e) => set('address', e.target.value)}
              />
            )}
          </Field>
          <Field label="Teléfono">
            {(id) => (
              <TextInput
                id={id}
                inputMode="tel"
                value={form.phone}
                onChange={(e) => set('phone', e.target.value)}
              />
            )}
          </Field>
        </div>
      </section>

      <section className="flex flex-col gap-4 rounded-2xl bg-slate-900 p-5">
        <div>
          <h2 className="text-xl font-bold">Datos tributarios</h2>
          <p className="text-sm text-slate-400">
            Salen en el comprobante y se usarán para la factura electrónica del SRI. Cópialos de tu
            RUC.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Régimen">
            {(id) => (
              <Select
                id={id}
                value={form.taxRegime}
                onChange={(e) => set('taxRegime', e.target.value as TaxRegime)}
              >
                {Object.values(TaxRegime).map((r) => (
                  <option key={r} value={r}>
                    {TAX_REGIME_LABELS[r]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <div className="flex flex-col gap-1.5">
            <span className="font-semibold">¿Obligado a llevar contabilidad?</span>
            <Toggle
              checked={form.keepsAccounting}
              onChange={(v) => set('keepsAccounting', v)}
              label="Obligado a llevar contabilidad"
              onLabel="Sí"
              offLabel="No"
            />
          </div>
          <Field label="Dirección de la matriz" hint="Si es la misma del local, déjala vacía.">
            {(id) => (
              <TextInput
                id={id}
                maxLength={200}
                value={form.mainAddress}
                onChange={(e) => set('mainAddress', e.target.value)}
              />
            )}
          </Field>
          <Field
            label="Contribuyente especial (Nº de resolución)"
            hint="Solo si el SRI te designó. Si no, déjalo vacío."
          >
            {(id) => (
              <TextInput
                id={id}
                maxLength={20}
                value={form.specialTaxpayer}
                onChange={(e) => set('specialTaxpayer', e.target.value)}
              />
            )}
          </Field>
        </div>
      </section>

      <section className="flex flex-col gap-4 rounded-2xl bg-slate-900 p-5">
        <h2 className="text-xl font-bold">{store ? 'Impuestos' : 'Impuestos y cargos'}</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            label="IVA general (%)"
            hint={`Cada ${store ? 'producto' : 'plato'} puede tener otra tarifa (ej.: 0 %).`}
          >
            {(id) => (
              <TextInput
                id={id}
                inputMode="decimal"
                required
                value={form.iva}
                onChange={(e) => set('iva', e.target.value)}
              />
            )}
          </Field>
          <div className="flex flex-col gap-1.5">
            <span className="font-semibold">
              {store ? '¿Los precios incluyen IVA?' : '¿Los precios del menú incluyen IVA?'}
            </span>
            <Toggle
              checked={form.pricesIncludeIva}
              onChange={(v) => set('pricesIncludeIva', v)}
              label="Los precios incluyen IVA"
              onLabel="Sí, incluyen IVA"
              offLabel="No, se suma al cobrar"
            />
          </div>
          {/* El cargo por servicio es de restaurante: las ventas de la tienda no lo cobran. */}
          {!store && (
            <>
              <div className="flex flex-col gap-1.5">
                <span className="font-semibold">Cargo por servicio</span>
                <Toggle
                  checked={form.serviceEnabled}
                  onChange={(v) => set('serviceEnabled', v)}
                  label="Cobrar cargo por servicio"
                  onLabel="Activado"
                  offLabel="Desactivado"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="font-semibold">Servicio en llevar y domicilio</span>
                <Toggle
                  checked={form.serviceOnTakeaway}
                  onChange={(v) => set('serviceOnTakeaway', v)}
                  label="Cobrar servicio en pedidos para llevar y a domicilio"
                  onLabel="También se cobra"
                  offLabel="No se cobra"
                  disabled={!form.serviceEnabled}
                />
              </div>
              <Field label="Servicio (%)" hint="Se calcula sobre la base sin IVA.">
                {(id) => (
                  <TextInput
                    id={id}
                    inputMode="decimal"
                    disabled={!form.serviceEnabled}
                    value={form.service}
                    onChange={(e) => set('service', e.target.value)}
                  />
                )}
              </Field>
            </>
          )}
        </div>
      </section>

      <section className="flex flex-col gap-4 rounded-2xl bg-slate-900 p-5">
        <div>
          <h2 className="text-xl font-bold">
            {store ? 'Estilo de la tienda online' : 'Estilo de la carta QR'}
          </h2>
          <p className="text-sm text-slate-400">
            {store
              ? 'Cómo ven tus clientes la tienda online al escanear el QR o abrir el enlace.'
              : 'Cómo ven la carta tus clientes al escanear el QR de la mesa.'}{' '}
            Se aplica al guardar, sin reimprimir los carteles.
          </p>
        </div>
        <CartaStylePicker
          restaurantName={form.name}
          store={store}
          style={form.cartaStyle}
          color={form.cartaColor}
          logoUrl={form.logoUrl}
          onChange={(patch) => {
            setSaved(false);
            setForm({
              ...form,
              ...(patch.style !== undefined ? { cartaStyle: patch.style } : {}),
              ...(patch.color !== undefined ? { cartaColor: patch.color } : {}),
              ...(patch.logoUrl !== undefined ? { logoUrl: patch.logoUrl } : {}),
            });
          }}
        />
      </section>

      <section className="flex flex-col gap-4 rounded-2xl bg-slate-900 p-5">
        <div>
          <h2 className="text-xl font-bold">Estilo de las pantallas</h2>
          <p className="text-sm text-slate-400">
            Cómo se ve doGui para ti y tu personal (caja, ventas, administración
            {store ? '' : ', meseros y cocina'}). Se aplica en todos los equipos al guardar.
          </p>
        </div>
        <AppThemePicker
          theme={form.appTheme}
          useBrand={form.appBrand}
          brandColor={form.cartaColor}
          onChange={(patch) => {
            setSaved(false);
            setForm({
              ...form,
              ...(patch.theme !== undefined ? { appTheme: patch.theme } : {}),
              ...(patch.useBrand !== undefined ? { appBrand: patch.useBrand } : {}),
            });
          }}
        />
      </section>

      <section className="flex flex-col gap-4 rounded-2xl bg-slate-900 p-5">
        <h2 className="text-xl font-bold">Operación</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {/* Mesas, carta QR y cocina son solo de restaurante. */}
          {!store && (
            <>
              <Field
                label="Carta QR de las mesas"
                hint="Los pedidos desde la carta llegan a los meseros para confirmar antes de ir a cocina."
              >
                {(id) => (
                  <Select
                    id={id}
                    value={form.qrMode}
                    onChange={(e) => set('qrMode', e.target.value as QrMode)}
                  >
                    {Object.values(QrMode).map((m) => (
                      <option key={m} value={m}>
                        {QR_MODE_LABELS[m]}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <div className="flex flex-col gap-1.5">
                <span className="font-semibold">Indicaciones del cliente en la carta QR</span>
                <Toggle
                  checked={form.cartaNotes}
                  onChange={(v) => set('cartaNotes', v)}
                  label="El cliente puede escribir indicaciones para la cocina"
                  onLabel="Permitidas"
                  offLabel="No"
                />
                <span className="text-sm text-slate-400">
                  Si está en «No», la carta no muestra el campo «Indicaciones». Las notas rápidas de
                  cada plato siguen saliendo.
                </span>
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="font-semibold">Juego mientras esperan</span>
                <Toggle
                  checked={form.cartaGame}
                  onChange={(v) => set('cartaGame', v)}
                  label="Mostrar «Juega mientras esperas» en la carta y en los pedidos online"
                  onLabel="Visible"
                  offLabel="No"
                />
                <span className="text-sm text-slate-400">
                  Un juego de memoria con las fotos de tus platos y los colores de tu carta. Dura un
                  par de minutos y no pide datos al cliente.
                </span>
              </div>
              <Field
                label="Alerta en cocina (minutos)"
                hint="La tarjeta cambia de color al superarlos."
              >
                {(id) => (
                  <TextInput
                    id={id}
                    type="number"
                    min={1}
                    max={180}
                    required
                    value={form.kitchenAlertMinutes}
                    onChange={(e) => set('kitchenAlertMinutes', e.target.value)}
                  />
                )}
              </Field>
            </>
          )}
          <Field
            label="Volver al PIN sin uso (minutos)"
            hint={`En celulares y cajas vinculados: si nadie toca la pantalla, se cierra la sesión. 0 = nunca.${store ? '' : ' La cocina no se cierra.'}`}
          >
            {(id) => (
              <TextInput
                id={id}
                type="number"
                min={0}
                max={120}
                required
                value={form.autoLockMinutes}
                onChange={(e) => set('autoLockMinutes', e.target.value)}
              />
            )}
          </Field>
          <Field
            label="Límite para «Consumidor final» (USD)"
            hint={`Sobre este monto hay que identificar al cliente. Actual: ${formatCents(settings.data!.consumidorFinalLimitCents)}`}
          >
            {(id) => (
              <TextInput
                id={id}
                inputMode="decimal"
                required
                value={form.consumidorFinalLimit}
                onChange={(e) => set('consumidorFinalLimit', e.target.value)}
              />
            )}
          </Field>
        </div>
      </section>

      <ErrorText>{action.error}</ErrorText>
      <div className="flex items-center gap-4">
        <button type="submit" className="btn-primary" disabled={action.busy}>
          {action.busy ? 'Guardando…' : 'Guardar cambios'}
        </button>
        {saved && (
          <p role="status" className="font-semibold text-emerald-400">
            <Check className={ic} aria-hidden /> Guardado
          </p>
        )}
      </div>
    </form>
  );
}

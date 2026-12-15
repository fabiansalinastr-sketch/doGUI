import { type BillingIssuerDto, type PlatformRestaurantDto } from '@dogui/shared';
import { ReceiptText } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ErrorText, Select } from '@/components/ui';
import { useAction } from '@/hooks/useApi';
import { platformFetch } from './platformApi';

const ENV_LABEL: Record<string, string> = {
  PRUEBAS: 'Pruebas',
  PRODUCCION: 'Producción',
  APAGADO: 'Apagada',
};

/**
 * Cuenta de doGui que emite las facturas de las suscripciones. Es un negocio más de la plataforma
 * (con el RUC de doGui y su firma en Administración → SRI); cada pago registrado se le factura al
 * negocio que pagó y el PDF le llega al dueño por correo.
 */
export function BillingIssuerCard({ restaurants }: { restaurants: PlatformRestaurantDto[] }) {
  const [state, setState] = useState<BillingIssuerDto | null>(null);
  const [editing, setEditing] = useState(false);
  const [choice, setChoice] = useState('');
  const action = useAction();

  useEffect(() => {
    void platformFetch<BillingIssuerDto>('/facturacion').then(setState, () => undefined);
  }, []);

  async function save() {
    const res = await action.run(() =>
      platformFetch<BillingIssuerDto>('/facturacion', {
        method: 'PUT',
        body: { issuerRestaurantId: choice || null },
      }),
    );
    if (res) {
      setState(res);
      setEditing(false);
    }
  }

  if (!state) return null;
  const issuer = state.issuer;
  const ready = issuer && issuer.problems.length === 0;

  return (
    <section
      className={`flex flex-col gap-3 rounded-2xl p-4 ${
        ready ? 'bg-slate-900' : 'bg-amber-500/10 ring-1 ring-amber-500/40'
      }`}
      aria-labelledby="billing-issuer-title"
    >
      <div className="flex flex-wrap items-start gap-3">
        <ReceiptText
          className={`mt-0.5 h-5 w-5 shrink-0 ${ready ? 'text-[var(--viz-good)]' : 'text-amber-300'}`}
          aria-hidden
        />
        <div className="min-w-0 flex-1 text-sm">
          <h2 id="billing-issuer-title" className="font-semibold text-slate-100">
            Facturas de las suscripciones
          </h2>
          {issuer ? (
            <>
              <p className="text-slate-300">
                Emite <b>{issuer.name}</b>
                {issuer.ruc && ` · RUC ${issuer.ruc}`} ·{' '}
                {ENV_LABEL[issuer.environment] ?? issuer.environment}
              </p>
              {issuer.problems.length > 0 && (
                <ul className="mt-1 list-inside list-disc text-amber-200">
                  {issuer.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              )}
              {issuer.problems.length > 0 && (
                <p className="mt-1 text-slate-400">
                  Entra como dueño a esa cuenta y complétalo en Administración → Ajustes y SRI.
                </p>
              )}
            </>
          ) : (
            <p className="text-amber-200">
              Aún no se emiten facturas por los pagos. Elige la cuenta de doGui (con tu RUC y tu
              firma electrónica) que las emite.
            </p>
          )}
        </div>
        {!editing && (
          <button
            type="button"
            className="btn-secondary px-4 text-base"
            onClick={() => {
              setChoice(issuer?.id ?? '');
              setEditing(true);
            }}
          >
            {issuer ? 'Cambiar' : 'Elegir cuenta'}
          </button>
        )}
      </div>
      {editing && (
        <div className="flex flex-wrap gap-2">
          <Select
            aria-label="Cuenta que emite las facturas"
            value={choice}
            onChange={(e) => setChoice(e.target.value)}
            className="w-auto flex-1"
          >
            <option value="">Ninguna (no facturar)</option>
            {restaurants
              .filter((r) => !r.archivedAt)
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                  {r.ruc ? ` · RUC ${r.ruc}` : ''}
                </option>
              ))}
          </Select>
          <button
            type="button"
            className="btn-primary"
            disabled={action.busy}
            onClick={() => void save()}
          >
            Guardar
          </button>
          <button type="button" className="btn-secondary" onClick={() => setEditing(false)}>
            Cancelar
          </button>
        </div>
      )}
      <ErrorText>{action.error}</ErrorText>
    </section>
  );
}

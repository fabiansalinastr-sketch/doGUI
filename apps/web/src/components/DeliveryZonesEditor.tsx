import { Plus, Trash2 } from 'lucide-react';
import { type DeliveryZoneDto, formatCents, parseToCents } from '@dogui/shared';
import { type FormEvent, useState } from 'react';
import { ErrorText, TextInput, Toggle } from '@/components/ui';
import { useAction, useApiGet } from '@/hooks/useApi';
import { apiFetch } from '@/lib/api';
import { ic } from '@/lib/icon';

/**
 * Zonas de reparto con su costo (Centro $2, Norte $3…). El cliente elige la suya al pedir
 * envío. Sirve para tiendas y, más adelante, restaurantes.
 */
export function DeliveryZonesEditor({ className = '' }: { className?: string }) {
  const zones = useApiGet<DeliveryZoneDto[]>('/delivery-zones');
  const action = useAction();
  const [name, setName] = useState('');
  const [fee, setFee] = useState('');

  async function add(e: FormEvent) {
    e.preventDefault();
    const feeCents = parseToCents(fee);
    if (feeCents === null || feeCents < 0) {
      action.setError('Escribe el costo del envío a esa zona, por ejemplo 2,50.');
      return;
    }
    const sortOrder = (zones.data ?? []).reduce((m, z) => Math.max(m, z.sortOrder + 1), 0);
    const r = await action.run(() =>
      apiFetch('/delivery-zones', { method: 'POST', body: { name, feeCents, sortOrder } }),
    );
    if (r) {
      setName('');
      setFee('');
      await zones.reload();
    }
  }

  async function patch(z: DeliveryZoneDto, body: Partial<DeliveryZoneDto>) {
    if (await action.run(() => apiFetch(`/delivery-zones/${z.id}`, { method: 'PATCH', body }))) {
      await zones.reload();
    }
  }

  async function remove(z: DeliveryZoneDto) {
    if (!window.confirm(`¿Quitar la zona «${z.name}»? Los pedidos anteriores no cambian.`)) return;
    if (await action.run(() => apiFetch(`/delivery-zones/${z.id}`, { method: 'DELETE' }))) {
      await zones.reload();
    }
  }

  const list = zones.data ?? [];
  return (
    <section className={`flex flex-col gap-4 rounded-2xl bg-slate-900 p-5 ${className}`}>
      <div>
        <h3 className="text-xl font-bold">Zonas de reparto</h3>
        <p className="text-slate-400">
          Cada zona con su costo de envío. Si creas zonas, el cliente elige la suya al pedir; sin
          zonas se cobra el envío fijo configurado.
        </p>
      </div>
      {list.length > 0 && (
        <ul className="flex flex-col gap-2">
          {list.map((z) => (
            <ZoneRow
              key={`${z.id}-${z.feeCents}-${z.name}`}
              zone={z}
              busy={action.busy}
              onSave={(body) => void patch(z, body)}
              onRemove={() => void remove(z)}
            />
          ))}
        </ul>
      )}
      <form onSubmit={add} className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-1 basis-40 flex-col gap-1">
          <span className="text-sm font-semibold">Nueva zona</span>
          <TextInput
            required
            minLength={2}
            maxLength={60}
            placeholder="Ej.: Norte, Centro, Samborondón"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="flex w-28 flex-col gap-1">
          <span className="text-sm font-semibold">Costo (USD)</span>
          <TextInput
            required
            inputMode="decimal"
            placeholder="2,50"
            value={fee}
            onChange={(e) => setFee(e.target.value)}
          />
        </label>
        <button type="submit" className="btn-secondary" disabled={action.busy}>
          <Plus className={ic} aria-hidden /> Agregar
        </button>
      </form>
      <ErrorText>{action.error ?? zones.error}</ErrorText>
    </section>
  );
}

function ZoneRow({
  zone: z,
  busy,
  onSave,
  onRemove,
}: {
  zone: DeliveryZoneDto;
  busy: boolean;
  onSave(body: Partial<DeliveryZoneDto>): void;
  onRemove(): void;
}) {
  const [fee, setFee] = useState((z.feeCents / 100).toFixed(2).replace('.', ','));
  const cents = parseToCents(fee);
  const changed = cents !== null && cents >= 0 && cents !== z.feeCents;
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-950/60 px-3 py-2">
      <span className={`min-w-0 flex-1 font-semibold ${z.active ? '' : 'text-slate-500'}`}>
        {z.name}
      </span>
      <div className="w-24 shrink-0">
        <TextInput
          inputMode="decimal"
          aria-label={`Costo de envío a ${z.name}`}
          value={fee}
          onChange={(e) => setFee(e.target.value)}
        />
      </div>
      {changed && (
        <button
          type="button"
          className="btn-primary px-3 text-base"
          disabled={busy}
          onClick={() => onSave({ feeCents: cents })}
        >
          Guardar {formatCents(cents)}
        </button>
      )}
      <Toggle
        checked={z.active}
        onChange={(v) => onSave({ active: v })}
        label={`Zona ${z.name} activa`}
        onLabel="Activa"
        offLabel="Pausada"
      />
      <button
        type="button"
        className="btn-secondary px-3 text-red-300"
        onClick={onRemove}
        aria-label={`Quitar la zona ${z.name}`}
        title="Quitar"
      >
        <Trash2 className="h-5 w-5" aria-hidden />
      </button>
    </li>
  );
}

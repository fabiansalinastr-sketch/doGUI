import { BellRing } from 'lucide-react';
import { useAlerts } from '@/hooks/useAlerts';
import { ic } from '@/lib/icon';

/** Botón «Activar avisos»: sonido, notificaciones y avisos push de este dispositivo. */
export function EnableAlerts() {
  const { pending, enable } = useAlerts();
  if (!pending) return null;
  return (
    <button type="button" className="btn-primary text-base" onClick={() => void enable()}>
      <BellRing className={ic} aria-hidden /> Activar avisos
    </button>
  );
}

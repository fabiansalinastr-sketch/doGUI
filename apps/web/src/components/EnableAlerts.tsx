import { BellRing } from 'lucide-react';
import { useState } from 'react';
import { useAudioUnlocked } from '@/hooks/useAudioUnlocked';
import { unlockAudio } from '@/lib/sound';
import { ic } from '@/lib/icon';

/**
 * Botón para activar sonido y notificaciones. Los navegadores solo los permiten después de que
 * la persona toque la pantalla, así que se pide una vez por dispositivo.
 */
export function EnableAlerts() {
  const audio = useAudioUnlocked();
  const canNotify = typeof window !== 'undefined' && 'Notification' in window;
  const [perm, setPerm] = useState(canNotify ? Notification.permission : 'denied');

  if (audio && (!canNotify || perm !== 'default')) return null;

  async function enable() {
    await unlockAudio();
    if (canNotify && Notification.permission === 'default') {
      setPerm(await Notification.requestPermission().catch(() => 'denied' as const));
    }
  }

  return (
    <button type="button" className="btn-primary text-base" onClick={() => void enable()}>
      <BellRing className={ic} aria-hidden /> Activar avisos
    </button>
  );
}

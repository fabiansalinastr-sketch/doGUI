import { useState } from 'react';
import { useAudioUnlocked } from '@/hooks/useAudioUnlocked';
import { enablePush } from '@/lib/push';
import { unlockAudio } from '@/lib/sound';

/**
 * Sonido y notificaciones de este dispositivo. Los navegadores solo los permiten después de que
 * la persona toque la pantalla, así que se pide una vez por dispositivo. Con el permiso, el
 * celular queda suscrito a los avisos push (llegan aunque doGui esté cerrado).
 */
export function useAlerts(): { pending: boolean; enable: () => Promise<void> } {
  const audio = useAudioUnlocked();
  const canNotify = typeof window !== 'undefined' && 'Notification' in window;
  const [perm, setPerm] = useState(canNotify ? Notification.permission : 'denied');

  async function enable() {
    await unlockAudio();
    if (canNotify && Notification.permission === 'default') {
      setPerm(await Notification.requestPermission().catch(() => 'denied' as const));
    }
    await enablePush().catch(() => undefined);
  }

  return { pending: !audio || (canNotify && perm === 'default'), enable };
}

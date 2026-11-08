import { useSyncExternalStore } from 'react';
import { isAudioUnlocked, onAudioStateChange } from '@/lib/sound';

export function useAudioUnlocked(): boolean {
  return useSyncExternalStore(onAudioStateChange, isAudioUnlocked, () => false);
}

import { useOnlineStatus } from '@/hooks/useOnlineStatus';

export function ConnectionBanner() {
  const online = useOnlineStatus();
  if (online) return null;
  return (
    <div
      role="status"
      className="sticky top-0 z-50 bg-amber-500 px-4 py-2 text-center text-base font-bold text-slate-950"
    >
      Sin conexión — los cambios se guardarán en este dispositivo
    </div>
  );
}

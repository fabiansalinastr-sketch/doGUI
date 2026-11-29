import { ChevronRight, TriangleAlert } from 'lucide-react';
import { type KitchenSettingsDto } from '@dogui/shared';
import { Link } from 'react-router-dom';
import { useApiGet } from '@/hooks/useApi';

/** Aviso en el panel del dueño: ingredientes de cocina en o bajo su mínimo. */
export function KitchenLowAlert() {
  const st = useApiGet<KitchenSettingsDto>('/kitchen/settings');
  const n = st.data?.lowCount ?? 0;
  if (n === 0) return null;
  return (
    <Link
      to="/admin/cocina"
      className="flex items-center gap-3 rounded-2xl bg-red-500/15 p-4 font-semibold text-red-200 ring-1 ring-red-500/40 hover:ring-red-400"
    >
      <TriangleAlert className="h-6 w-6 shrink-0" aria-hidden />
      <span className="flex-1">
        {n === 1 ? '1 ingrediente se está acabando' : `${n} ingredientes se están acabando`}: revisa
        el inventario de cocina.
      </span>
      <ChevronRight className="h-5 w-5 shrink-0" aria-hidden />
    </Link>
  );
}

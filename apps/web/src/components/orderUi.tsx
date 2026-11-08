import { type ItemStatus, ITEM_STATUS_LABELS } from '@dogui/shared';
import { ITEM_STATUS_STYLES } from '@/lib/orderLabels';

export function ItemStatusBadge({ status }: { status: ItemStatus }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-3 py-1 text-sm font-bold ${ITEM_STATUS_STYLES[status]}`}
    >
      {ITEM_STATUS_LABELS[status]}
    </span>
  );
}

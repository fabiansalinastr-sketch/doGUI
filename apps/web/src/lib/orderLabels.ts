import { type ItemStatus, type TableStatus } from '@dogui/shared';

export const TABLE_STATUS_LABELS: Record<TableStatus, string> = {
  LIBRE: 'Libre',
  OCUPADA: 'Ocupada',
  POR_COBRAR: 'Por cobrar',
};

export const TABLE_STATUS_STYLES: Record<TableStatus, string> = {
  LIBRE: 'bg-slate-900 ring-1 ring-slate-700 text-slate-200',
  OCUPADA: 'bg-sky-950/60 ring-1 ring-sky-400/80 text-sky-50',
  POR_COBRAR: 'bg-amber-950/60 ring-1 ring-amber-300/90 text-amber-50',
};

export const ITEM_STATUS_STYLES: Record<ItemStatus, string> = {
  PENDIENTE: 'bg-slate-700 text-slate-100',
  EN_PREPARACION: 'bg-amber-500 text-slate-950',
  LISTO: 'bg-emerald-500 text-slate-950',
  ENTREGADO: 'bg-slate-800 text-slate-400',
  CANCELADO: 'bg-red-900/60 text-red-200',
};

export function formatTime(iso: string): string {
  return new Intl.DateTimeFormat('es-EC', {
    timeZone: 'America/Guayaquil',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

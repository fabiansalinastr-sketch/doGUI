import { ChevronDown, ChevronUp, X } from 'lucide-react';
import {
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
  useEffect,
  useId,
} from 'react';

/** Componentes base de formulario y diálogo: grandes, de alto contraste y accesibles. */

const inputClass =
  'min-h-touch w-full rounded-xl border border-slate-700 bg-slate-950 px-4 text-lg text-slate-100 outline-none placeholder:text-slate-500 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30 disabled:opacity-50';

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      {children(id)}
      {hint && <p className="text-sm text-slate-400">{hint}</p>}
    </div>
  );
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${inputClass} ${props.className ?? ''}`} />;
}

export function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea {...props} className={`${inputClass} min-h-[96px] py-3 ${props.className ?? ''}`} />
  );
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`${inputClass} ${props.className ?? ''}`} />;
}

/** Interruptor grande (≥ 48 px) para sí/no. */
export function Toggle({
  checked,
  onChange,
  label,
  disabled,
  onLabel = 'Sí',
  offLabel = 'No',
}: {
  checked: boolean;
  onChange(next: boolean): void;
  label: string;
  disabled?: boolean;
  onLabel?: string;
  offLabel?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`inline-flex min-h-touch min-w-[120px] items-center justify-center gap-2 rounded-xl px-4 font-semibold ring-1 ring-inset transition active:scale-95 disabled:opacity-50 ${
        // Encendido: verde suave con punto, no un bloque sólido (en listas se repite mucho).
        checked
          ? 'bg-emerald-500/15 text-emerald-200 ring-emerald-400/40'
          : 'bg-slate-800 text-slate-300 ring-slate-700'
      }`}
    >
      <span
        aria-hidden
        className={`h-2.5 w-2.5 rounded-full ${checked ? 'bg-emerald-400' : 'bg-slate-500'}`}
      />
      {checked ? onLabel : offLabel}
    </button>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="rounded-xl bg-red-500/10 px-4 py-3 font-semibold text-red-300">
      {children}
    </p>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  onClose(): void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="modal-backdrop fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="modal-panel flex max-h-[92vh] w-full max-w-xl flex-col rounded-t-2xl bg-slate-900 shadow-2xl sm:rounded-2xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-slate-800 px-5 py-3">
          <h2 className="text-xl font-bold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="btn px-3 text-slate-300 hover:bg-slate-800"
            aria-label="Cerrar"
          >
            <X className="h-6 w-6" aria-hidden />
          </button>
        </header>
        <div className="flex flex-col gap-4 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <footer className="flex gap-3 border-t border-slate-800 px-5 py-3">{footer}</footer>
        )}
      </div>
    </div>
  );
}

/** Botones ▲▼ para cambiar el orden de aparición. */
export function MoveButtons({
  index,
  total,
  onMove,
  disabled,
}: {
  index: number;
  total: number;
  onMove(from: number, to: number): void;
  disabled?: boolean;
}) {
  return (
    <div className="flex gap-1">
      <button
        type="button"
        className="btn-secondary min-w-touch px-0"
        aria-label="Subir"
        disabled={disabled || index === 0}
        onClick={() => onMove(index, index - 1)}
      >
        <ChevronUp className="h-6 w-6" aria-hidden />
      </button>
      <button
        type="button"
        className="btn-secondary min-w-touch px-0"
        aria-label="Bajar"
        disabled={disabled || index === total - 1}
        onClick={() => onMove(index, index + 1)}
      >
        <ChevronDown className="h-6 w-6" aria-hidden />
      </button>
    </div>
  );
}

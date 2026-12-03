import { APP_NAME } from '@dogui/shared';

/** Isotipo (la D y la G de la marca). Decorativo: el nombre siempre va en texto al lado. */
export function LogoMark({ className = 'h-10 w-10' }: { className?: string }) {
  return (
    <img
      src="/brand/dogui-icono-oscuro.svg"
      alt=""
      className={`shrink-0 ${className}`}
      draggable={false}
    />
  );
}

/** Logotipo completo: isotipo arriba y «doGui» debajo, como en la marca. */
export function Wordmark({ size = 'lg' }: { size?: 'md' | 'lg' }) {
  const lg = size === 'lg';
  return (
    <div className="flex flex-col items-center gap-3">
      <LogoMark
        className={lg ? 'h-20 w-20 drop-shadow-[0_8px_16px_rgba(0,0,0,0.45)]' : 'h-14 w-14'}
      />
      <p
        className={`font-brand font-[800] leading-none tracking-tight text-[#d6d8db] ${
          lg ? 'text-5xl' : 'text-4xl'
        }`}
      >
        {APP_NAME}
      </p>
    </div>
  );
}

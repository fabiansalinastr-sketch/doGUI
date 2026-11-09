import { LogoMark } from './Brand';

export function Splash() {
  return (
    <div className="flex flex-1 items-center justify-center" role="status" aria-live="polite">
      <LogoMark className="h-16 w-16 animate-pulse motion-reduce:animate-none" />
      <span className="sr-only">Cargando…</span>
    </div>
  );
}

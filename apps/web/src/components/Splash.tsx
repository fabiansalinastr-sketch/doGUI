export function Splash() {
  return (
    <div className="flex flex-1 items-center justify-center" role="status" aria-live="polite">
      <img src="/icon.svg" alt="" className="h-16 w-16 animate-pulse" />
      <span className="sr-only">Cargando…</span>
    </div>
  );
}

/** ¿Pasó el tiempo sin uso para volver al PIN? */
export function shouldLock(lastActivity: number, now: number, minutes: number): boolean {
  return minutes > 0 && now - lastActivity >= minutes * 60_000;
}

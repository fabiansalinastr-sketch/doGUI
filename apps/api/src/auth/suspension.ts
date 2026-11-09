import { ForbiddenException } from '@nestjs/common';

/** Un restaurante suspendido por la plataforma no puede entrar (sus datos se conservan). */
export function assertNotSuspended(r: { suspendedAt: Date | null }): void {
  if (r.suspendedAt) {
    throw new ForbiddenException(
      'Este restaurante está suspendido. Comunícate con doGui para reactivarlo.',
    );
  }
}

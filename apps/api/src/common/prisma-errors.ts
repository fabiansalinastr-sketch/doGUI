import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export function isUniqueViolation(e: unknown, field?: string): boolean {
  if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== 'P2002') return false;
  if (!field) return true;
  const target = (e.meta as { target?: unknown } | undefined)?.target;
  return String(target ?? '').includes(field);
}

/** Ejecuta `op` y traduce un nombre duplicado a 409 con un mensaje en español. */
export async function withUniqueName<T>(op: () => Promise<T>, message: string): Promise<T> {
  try {
    return await op();
  } catch (e) {
    if (isUniqueViolation(e, 'name')) throw new ConflictException(message);
    throw e;
  }
}

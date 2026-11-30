/* eslint-disable no-console */
/**
 * Cambia el pepper de los PIN (AUTH_PIN_PEPPER) sin que nadie tenga que volver a crear su PIN.
 *
 * Cada usuario guarda pinLookup = HMAC(pepper, restaurantId:PIN). Como el PIN tiene solo 4 dígitos
 * y aquí se conoce el pepper anterior, se prueba 0000–9999 hasta dar con el que produce ese
 * pinLookup y se recalcula con el pepper nuevo. pinHash (bcrypt) no depende del pepper y no cambia.
 *
 *   AUTH_PIN_PEPPER_NUEVO=<nuevo> node dist/admin/rotar-pepper.js      (dentro de Docker)
 *
 * Usa el AUTH_PIN_PEPPER actual como pepper anterior. Todo ocurre en una sola transacción: si algo
 * falla, la base queda como estaba. Después hay que poner el pepper nuevo en .env y reiniciar la API
 * (scripts/rotar-pepper-servidor.sh hace todo el proceso).
 */
import { PrismaClient } from '@prisma/client';
import { pinLookup } from '../auth/crypto';

export interface RepepperResult {
  /** Usuarios cuyo PIN se volvió a guardar con el pepper nuevo. */
  migrated: number;
  /** Usuarios con un pinLookup que no corresponde a ningún PIN (no podían entrar): se les quita el
   *  PIN para que el dueño les asigne uno. */
  cleared: { id: string; name: string; restaurantId: string }[];
}

/** El PIN de 4 dígitos cuyo HMAC con este pepper da `lookup`, o null. */
export function findPin(pepper: string, restaurantId: string, lookup: string): string | null {
  for (let n = 0; n < 10_000; n++) {
    const pin = String(n).padStart(4, '0');
    if (pinLookup(pepper, restaurantId, pin) === lookup) return pin;
  }
  return null;
}

export async function repepperPins(
  prisma: PrismaClient,
  oldPepper: string,
  newPepper: string,
  /** Solo estos negocios (pruebas); por defecto, todos. */
  restaurantIds?: string[],
): Promise<RepepperResult> {
  if (newPepper.length < 16) throw new Error('El pepper nuevo debe tener al menos 16 caracteres.');
  if (newPepper === oldPepper) throw new Error('El pepper nuevo es igual al actual.');

  return prisma.$transaction(
    async (tx) => {
      const users = await tx.user.findMany({
        where: {
          pinLookup: { not: null },
          ...(restaurantIds ? { restaurantId: { in: restaurantIds } } : {}),
        },
        select: { id: true, name: true, restaurantId: true, pinLookup: true },
      });
      const result: RepepperResult = { migrated: 0, cleared: [] };
      // Primero se libera cada pinLookup y luego se escribe el nuevo: así el índice único
      // (restaurantId, pinLookup) nunca choca entre un valor viejo y uno nuevo a mitad de camino.
      const updates: { id: string; lookup: string | null }[] = [];
      for (const u of users) {
        const pin = findPin(oldPepper, u.restaurantId, u.pinLookup!);
        if (pin === null) {
          result.cleared.push({ id: u.id, name: u.name, restaurantId: u.restaurantId });
          updates.push({ id: u.id, lookup: null });
        } else {
          updates.push({ id: u.id, lookup: pinLookup(newPepper, u.restaurantId, pin) });
          result.migrated++;
        }
      }
      await tx.user.updateMany({
        where: { id: { in: users.map((u) => u.id) } },
        data: { pinLookup: null },
      });
      for (const up of updates) {
        await tx.user.update({
          where: { id: up.id },
          data: up.lookup === null ? { pinLookup: null, pinHash: null } : { pinLookup: up.lookup },
        });
      }
      return result;
    },
    { timeout: 120_000 },
  );
}

async function main() {
  const oldPepper = process.env.AUTH_PIN_PEPPER ?? '';
  const newPepper = process.env.AUTH_PIN_PEPPER_NUEVO ?? '';
  if (!oldPepper) throw new Error('Falta AUTH_PIN_PEPPER (el pepper actual).');
  if (!newPepper) throw new Error('Falta AUTH_PIN_PEPPER_NUEVO (el pepper nuevo).');
  const prisma = new PrismaClient();
  try {
    const r = await repepperPins(prisma, oldPepper, newPepper);
    console.log(`PIN actualizados: ${r.migrated}.`);
    for (const c of r.cleared) {
      console.log(`Sin PIN válido (se le quitó; asignar uno nuevo): ${c.name} [${c.restaurantId}]`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}

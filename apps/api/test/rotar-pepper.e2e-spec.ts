import { PrismaClient } from '@prisma/client';
import { repepperPins } from '../src/admin/rotar-pepper';
import { pinLookup, verifySecret } from '../src/auth/crypto';
import { createTestRestaurant, deleteRestaurants, type TestRestaurant } from './helpers';

/** Cambiar el pepper de los PIN sin que nadie tenga que volver a registrar su PIN. */
describe('Rotar AUTH_PIN_PEPPER', () => {
  const prisma = new PrismaClient();
  const oldPepper = process.env.AUTH_PIN_PEPPER!;
  const newPepper = 'pepper-nuevo-de-prueba-0123456789';
  let a: TestRestaurant;
  let b: TestRestaurant;

  beforeAll(async () => {
    // Mismos PIN en dos negocios: el HMAC incluye el restaurante, así que los lookups difieren.
    a = await createTestRestaurant(prisma, 'pepper-a', { waiter: '0042', cashier: '9999' });
    b = await createTestRestaurant(prisma, 'pepper-b', { waiter: '0042' });
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id, b.id]);
    await prisma.$disconnect();
  });

  it('recalcula cada pinLookup con el pepper nuevo y no toca el bcrypt', async () => {
    const before = await prisma.user.findUniqueOrThrow({ where: { id: a.waiter.id } });
    // Un usuario con un lookup que no corresponde a ningún PIN: se le quita el PIN.
    await prisma.user.update({ where: { id: b.cook.id }, data: { pinLookup: 'f'.repeat(64) } });

    const r = await repepperPins(prisma, oldPepper, newPepper, [a.id, b.id]);
    expect(r.migrated).toBe(7);
    expect(r.cleared.map((c) => c.id)).toEqual([b.cook.id]);

    for (const [rest, u] of [
      [a, a.waiter],
      [a, a.cashier],
      [a, a.owner],
      [b, b.waiter],
    ] as const) {
      const row = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
      expect(row.pinLookup).toBe(pinLookup(newPepper, rest.id, u.pin));
    }
    const after = await prisma.user.findUniqueOrThrow({ where: { id: a.waiter.id } });
    expect(after.pinHash).toBe(before.pinHash);
    expect(await verifySecret('0042', after.pinHash!)).toBe(true);

    const cleared = await prisma.user.findUniqueOrThrow({ where: { id: b.cook.id } });
    expect(cleared.pinLookup).toBeNull();
    expect(cleared.pinHash).toBeNull();
  });

  it('se puede volver al pepper anterior (vuelta atrás)', async () => {
    const r = await repepperPins(prisma, newPepper, oldPepper, [a.id, b.id]);
    expect(r.migrated).toBe(7);
    expect(r.cleared).toEqual([]);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: a.cashier.id } });
    expect(row.pinLookup).toBe(pinLookup(oldPepper, a.id, '9999'));
  });

  it('rechaza un pepper nuevo corto o igual al actual', async () => {
    await expect(repepperPins(prisma, oldPepper, 'corto', [a.id])).rejects.toThrow(/16/);
    await expect(repepperPins(prisma, oldPepper, oldPepper, [a.id])).rejects.toThrow(/igual/);
  });
});

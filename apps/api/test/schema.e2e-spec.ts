import { randomUUID } from 'node:crypto';
import { Prisma, PrismaClient } from '@prisma/client';

/**
 * Restricciones de la base de datos que Prisma no expresa (índices únicos parciales y CHECK).
 * Cada caso corre dentro de una transacción que siempre se revierte: no deja datos.
 */
const prisma = new PrismaClient();

class Rollback extends Error {}

type Tx = Prisma.TransactionClient;

/** Ejecuta `fn` en una transacción, devuelve el error que lance y revierte siempre. */
async function inRollback(fn: (tx: Tx) => Promise<void>): Promise<unknown> {
  let captured: unknown = null;
  try {
    await prisma.$transaction(async (tx) => {
      try {
        await fn(tx);
      } catch (e) {
        captured = e;
      }
      throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
  return captured;
}

async function baseData(tx: Tx) {
  const restaurant = await tx.restaurant.create({
    data: { slug: `test-${randomUUID()}`, name: 'Restaurante de prueba' },
  });
  const user = await tx.user.create({
    data: { restaurantId: restaurant.id, name: 'Prueba', role: 'CAJERO' },
  });
  const table = await tx.diningTable.create({
    data: { restaurantId: restaurant.id, name: 'Mesa T' },
  });
  return { restaurant, user, table };
}

const isUniqueViolation = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

const isCheckViolation = (e: unknown) => /check constraint|23514/i.test(String(e));

describe('Restricciones del esquema (e2e, requiere Postgres)', () => {
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('no permite dos cajas abiertas en el mismo restaurante', async () => {
    const err = await inRollback(async (tx) => {
      const { restaurant, user } = await baseData(tx);
      const data = { restaurantId: restaurant.id, openedById: user.id, openingCents: 5000 };
      await tx.cashSession.create({ data });
      await tx.cashSession.create({ data });
    });
    expect(isUniqueViolation(err)).toBe(true);
  });

  it('sí permite una caja abierta nueva cuando la anterior está cerrada', async () => {
    const err = await inRollback(async (tx) => {
      const { restaurant, user } = await baseData(tx);
      const data = { restaurantId: restaurant.id, openedById: user.id, openingCents: 5000 };
      await tx.cashSession.create({ data: { ...data, status: 'CERRADA', closedAt: new Date() } });
      await tx.cashSession.create({ data });
    });
    expect(err).toBeNull();
  });

  it('no permite dos pedidos abiertos en la misma mesa', async () => {
    const err = await inRollback(async (tx) => {
      const { restaurant, user, table } = await baseData(tx);
      const order = (n: number) => ({
        restaurantId: restaurant.id,
        clientId: randomUUID(),
        number: n,
        tableId: table.id,
        waiterId: user.id,
      });
      await tx.order.create({ data: order(1) });
      await tx.order.create({ data: { ...order(2), status: 'POR_COBRAR' } });
    });
    expect(isUniqueViolation(err)).toBe(true);
  });

  it('el mismo clientId no se puede insertar dos veces (sincronización idempotente)', async () => {
    const err = await inRollback(async (tx) => {
      const { restaurant, user, table } = await baseData(tx);
      const clientId = randomUUID();
      const base = { restaurantId: restaurant.id, clientId, tableId: table.id, waiterId: user.id };
      await tx.order.create({ data: { ...base, number: 1, status: 'CERRADO' } });
      await tx.order.create({ data: { ...base, number: 2 } });
    });
    expect(isUniqueViolation(err)).toBe(true);
  });

  it('rechaza precios negativos', async () => {
    const err = await inRollback(async (tx) => {
      const { restaurant } = await baseData(tx);
      const station = await tx.station.create({ data: { restaurantId: restaurant.id, name: 'X' } });
      const category = await tx.category.create({
        data: { restaurantId: restaurant.id, name: 'Y' },
      });
      await tx.dish.create({
        data: {
          restaurantId: restaurant.id,
          stationId: station.id,
          categoryId: category.id,
          name: 'Plato',
          priceCents: -1,
        },
      });
    });
    expect(isCheckViolation(err)).toBe(true);
  });
});

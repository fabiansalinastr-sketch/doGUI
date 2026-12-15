/* eslint-disable no-console */
/**
 * Seed de desarrollo: reemplaza el restaurante de EJEMPLO («El Fogón Ecuatoriano») con 30 días de
 * historial de ventas. Los demás restaurantes (los creados con `restaurante:crear`) no se tocan. Es determinístico (misma semilla → mismos datos, salvo "hoy").
 *
 *   pnpm --filter @dogui/api db:seed           (en tu máquina)
 *   docker compose exec api node dist/seed/seed.js   (dentro de Docker)
 */
import { DEFAULT_SETTINGS, localDateKey, formatCents } from '@dogui/shared';
import { PrismaClient } from '@prisma/client';
import { deleteRestaurants } from '../admin/restaurants';
import { hashSecret, pinLookup } from '../auth/crypto';
import { CATEGORIES, DEMO_RESTAURANT, DEMO_USERS, DISHES, STATIONS, TABLES } from './data';
import { generateHistory, type HistoryContext } from './history';
import { createOpenOrders } from './open-orders';
import { Rng } from './random';

const HISTORY_DAYS = 30;
const SEED = 20261107;
const CHUNK = 1000;

async function insertChunked<T>(
  label: string,
  rows: T[],
  insert: (chunk: T[]) => Promise<unknown>,
): Promise<void> {
  for (let i = 0; i < rows.length; i += CHUNK) await insert(rows.slice(i, i + CHUNK));
  console.log(`  · ${label}: ${rows.length}`);
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production' && process.env.SEED_ALLOW_PRODUCTION !== 'si') {
    throw new Error(
      'El seed reemplaza el restaurante de ejemplo. En producción define SEED_ALLOW_PRODUCTION=si si de verdad quieres crearlo.',
    );
  }
  const pepper = process.env.AUTH_PIN_PEPPER;
  if (!pepper || pepper.length < 16)
    throw new Error('Falta AUTH_PIN_PEPPER (mínimo 16 caracteres).');

  const prisma = new PrismaClient();
  const rng = new Rng(SEED);
  const started = Date.now();

  try {
    // Solo se borra el restaurante de ejemplo anterior; los restaurantes reales se conservan.
    const demoEmails = DEMO_USERS.flatMap((u) => (u.email ? [u.email] : []));
    const conflict = await prisma.account.findFirst({
      where: {
        email: { in: demoEmails },
        users: { some: { restaurant: { slug: { not: DEMO_RESTAURANT.slug } } } },
      },
      select: { email: true },
    });
    if (conflict) {
      throw new Error(
        `El correo de prueba ${conflict.email} ya lo usa otro restaurante; no se crea el ejemplo.`,
      );
    }
    const previous = await prisma.restaurant.findMany({
      where: { slug: DEMO_RESTAURANT.slug },
      select: { id: true },
    });
    if (previous.length > 0) {
      console.log('Borrando el restaurante de ejemplo anterior…');
      await deleteRestaurants(
        prisma,
        previous.map((r) => r.id),
      );
    }

    console.log('Creando restaurante de ejemplo…');
    const restaurant = await prisma.restaurant.create({
      data: { ...DEMO_RESTAURANT, ...DEFAULT_SETTINGS },
    });
    const restaurantId = restaurant.id;

    const users = {} as HistoryContext['users'];
    for (const u of DEMO_USERS) {
      const created = await prisma.user.create({
        data: {
          restaurantId,
          name: u.name,
          role: u.role,
          accountId: u.email
            ? (
                await prisma.account.create({
                  data: {
                    email: u.email,
                    name: u.name,
                    passwordHash: u.password ? await hashSecret(u.password) : null,
                  },
                })
              ).id
            : null,
          pinHash: await hashSecret(u.pin),
          pinLookup: pinLookup(pepper, restaurantId, u.pin),
        },
      });
      users[u.key] = created.id;
    }

    const stationIds: Record<string, string> = {};
    for (const s of STATIONS) {
      const created = await prisma.station.create({
        data: { restaurantId, name: s.name, sortOrder: s.sortOrder },
      });
      stationIds[s.key] = created.id;
    }

    const categoryIds: Record<string, string> = {};
    for (const [i, name] of CATEGORIES.entries()) {
      const created = await prisma.category.create({
        data: { restaurantId, name, sortOrder: i + 1 },
      });
      categoryIds[name] = created.id;
    }

    const dishes: HistoryContext['dishes'] = [];
    for (const [i, d] of DISHES.entries()) {
      const created = await prisma.dish.create({
        data: {
          restaurantId,
          categoryId: categoryIds[d.category]!,
          stationId: stationIds[d.station]!,
          name: d.name,
          description: d.description,
          ingredients: d.ingredients,
          priceCents: d.priceCents,
          sortOrder: i + 1,
        },
      });
      dishes.push({
        id: created.id,
        name: d.name,
        category: d.category,
        stationId: created.stationId,
        stationKey: d.station,
        priceCents: d.priceCents,
        popularity: d.popularity,
      });
    }

    const tables: HistoryContext['tables'] = [];
    for (const t of TABLES) {
      const created = await prisma.diningTable.create({ data: { restaurantId, ...t } });
      tables.push({ id: created.id, capacity: created.capacity });
    }

    console.log(`Generando ${HISTORY_DAYS} días de historial…`);
    const now = new Date();
    const history = generateHistory({
      rng,
      restaurantId,
      settings: {
        ivaRateBp: restaurant.ivaRateBp,
        pricesIncludeIva: restaurant.pricesIncludeIva,
        serviceEnabled: restaurant.serviceEnabled,
        serviceRateBp: restaurant.serviceRateBp,
        consumidorFinalLimitCents: restaurant.consumidorFinalLimitCents,
      },
      establishment: restaurant.invoiceEstablishment,
      emissionPoint: restaurant.invoiceEmissionPoint,
      users,
      dishes,
      tables,
      days: HISTORY_DAYS,
      now,
      todayKey: localDateKey(now, restaurant.timezone),
    });

    await insertChunked('clientes', history.customers, (c) =>
      prisma.customer.createMany({ data: c }),
    );
    await insertChunked('cajas', history.cashSessions, (c) =>
      prisma.cashSession.createMany({ data: c }),
    );
    await insertChunked('pedidos', history.orders, (c) => prisma.order.createMany({ data: c }));
    await insertChunked('rondas', history.rounds, (c) => prisma.orderRound.createMany({ data: c }));
    await insertChunked('cuentas', history.bills, (c) => prisma.bill.createMany({ data: c }));
    await insertChunked('ítems', history.items, (c) => prisma.orderItem.createMany({ data: c }));
    await insertChunked('pagos', history.payments, (c) => prisma.payment.createMany({ data: c }));
    await insertChunked('comprobantes', history.invoices, (c) =>
      prisma.invoice.createMany({ data: c }),
    );
    await insertChunked('eventos', history.events, (c) =>
      prisma.domainEvent.createMany({ data: c }),
    );

    const orderSeq = await createOpenOrders(prisma, rng, {
      restaurantId,
      users,
      dishes,
      tableIds: tables.map((t) => t.id),
      startNumber: history.orderSeq,
      now,
    });
    console.log(`  · pedidos abiertos ahora: ${orderSeq - history.orderSeq}`);

    await prisma.restaurant.update({
      where: { id: restaurantId },
      data: { orderSeq, invoiceSeq: history.invoiceSeq },
    });

    await verify(prisma, restaurantId);

    const revenue = history.bills.reduce((s, b) => s + b.totalCents, 0);
    console.log(`\nListo en ${((Date.now() - started) / 1000).toFixed(1)} s.`);
    console.log(`Ventas generadas: ${formatCents(revenue)} en ${history.orders.length} pedidos.\n`);
    console.log('Credenciales de prueba:');
    console.table(
      DEMO_USERS.map((u) => ({
        Rol: u.role,
        Nombre: u.name,
        Correo: u.email ?? '—',
        Contraseña: u.password ?? '—',
        PIN: u.pin,
      })),
    );
  } finally {
    await prisma.$disconnect();
  }
}

/** Comprobaciones de consistencia: si fallan, el seed falla. */
async function verify(prisma: PrismaClient, restaurantId: string): Promise<void> {
  const mismatched = await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT COUNT(*) AS n FROM (
      SELECT b.id
      FROM bills b LEFT JOIN payments p ON p."billId" = b.id
      WHERE b."restaurantId" = ${restaurantId}::uuid AND b.status = 'PAGADA'
      GROUP BY b.id, b."totalCents"
      HAVING COALESCE(SUM(p."amountCents"), 0) <> b."totalCents"
    ) x`;
  if (Number(mismatched[0]?.n ?? 0) > 0) {
    throw new Error(`Verificación: ${mismatched[0]!.n} cuentas cuyos pagos no suman el total.`);
  }

  const badCash = await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT COUNT(*) AS n FROM cash_sessions cs
    WHERE cs."restaurantId" = ${restaurantId}::uuid AND cs.status = 'CERRADA'
      AND cs."expectedCashCents" <> cs."openingCents" + COALESCE((
        SELECT SUM(p."amountCents") FROM payments p
        WHERE p."cashSessionId" = cs.id AND p.method = 'EFECTIVO'), 0)`;
  if (Number(badCash[0]?.n ?? 0) > 0) {
    throw new Error(
      `Verificación: ${badCash[0]!.n} cierres de caja con efectivo esperado incorrecto.`,
    );
  }

  const outOfSession = await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT COUNT(*) AS n FROM payments p JOIN cash_sessions cs ON cs.id = p."cashSessionId"
    WHERE p."restaurantId" = ${restaurantId}::uuid
      AND (p."createdAt" < cs."openedAt" OR (cs."closedAt" IS NOT NULL AND p."createdAt" > cs."closedAt"))`;
  if (Number(outOfSession[0]?.n ?? 0) > 0) {
    throw new Error(`Verificación: ${outOfSession[0]!.n} pagos fuera del horario de su caja.`);
  }

  const orphanItems = await prisma.orderItem.count({
    where: {
      restaurantId,
      status: { not: 'CANCELADO' },
      billId: null,
      order: { status: 'CERRADO' },
    },
  });
  if (orphanItems > 0) throw new Error(`Verificación: ${orphanItems} ítems cobrables sin cuenta.`);
  console.log('  ✓ verificación de consistencia');
}

/** En local carga el .env de la raíz si DATABASE_URL no está definida. */
function loadEnv(): void {
  if (process.env.DATABASE_URL) return;
  try {
    process.loadEnvFile('../../.env');
  } catch {
    // En Docker las variables llegan por el entorno.
  }
}

loadEnv();
main().catch((err: unknown) => {
  console.error('\n✗ El seed falló:', err instanceof Error ? err.message : err);
  process.exit(1);
});

import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  type ConsolidatedReportDto,
  type LoginResponse,
  type MeResponse,
  localDateKey,
  TIMEZONE,
  type UserDto,
} from '@dogui/shared';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { hashSecret, pinLookup } from '../src/auth/crypto';
import {
  bootApp,
  createTestRestaurant,
  deleteRestaurants,
  linkDevice,
  loginOwner,
  loginPin,
  type TestRestaurant,
} from './helpers';

/**
 * Un dueño con varios locales (una cuenta): entra una vez, cambia de local sin volver a iniciar
 * sesión y ve el consolidado de SUS locales. Cada token sigue siendo de un solo local.
 *
 * A (restaurante) y B (tienda) son de la misma cuenta; C es de otro dueño.
 */
describe('Dueño con varios locales (e2e)', () => {
  const prisma = new PrismaClient();
  const http = () => request(app.getHttpServer());
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const today = localDateKey(new Date(), TIMEZONE);
  const pepper = process.env.AUTH_PIN_PEPPER!;
  let app: INestApplication;
  let a: TestRestaurant;
  let b: TestRestaurant;
  let c: TestRestaurant;
  let ownerB: string;
  let accountId: string;

  const login = async (body: Record<string, unknown> = {}) =>
    (
      await http()
        .post('/api/auth/login')
        .send({ email: a.owner.email, password: a.owner.password, ...body })
        .expect(200)
    ).body as LoginResponse;

  /** Una sola caja abierta por local. */
  const cashes = new Map<string, { id: string }>();
  async function cashOf(r: TestRestaurant) {
    if (!cashes.has(r.id)) {
      cashes.set(
        r.id,
        await prisma.cashSession.create({
          data: { restaurantId: r.id, openedById: r.cashier.id, openingCents: 0 },
        }),
      );
    }
    return cashes.get(r.id)!;
  }

  /** Cuenta pagada en el restaurante: 1 pedido, pago con tarjeta. */
  async function paidBill(r: TestRestaurant, cents: number) {
    const cash = await cashOf(r);
    const table = await prisma.diningTable.create({
      data: { restaurantId: r.id, name: `Mesa ${randomUUID().slice(0, 6)}` },
    });
    const order = await prisma.order.create({
      data: {
        restaurantId: r.id,
        tableId: table.id,
        clientId: randomUUID(),
        number: Math.floor(Math.random() * 1e6),
        waiterId: r.waiter.id,
        status: 'CERRADO',
        closedAt: new Date(),
      },
    });
    const bill = await prisma.bill.create({
      data: {
        restaurantId: r.id,
        orderId: order.id,
        cashSessionId: cash.id,
        status: 'PAGADA',
        ivaRateBp: 1500,
        pricesIncludeIva: true,
        serviceRateBp: 0,
        grossCents: cents,
        baseCents: cents,
        ivaCents: 0,
        serviceCents: 0,
        totalCents: cents,
        paidAt: new Date(),
        paidById: r.cashier.id,
      },
    });
    await prisma.payment.create({
      data: {
        restaurantId: r.id,
        billId: bill.id,
        cashSessionId: cash.id,
        method: 'TARJETA',
        amountCents: cents,
        createdById: r.cashier.id,
      },
    });
  }

  /** Venta de tienda en efectivo; `voided` = anulada (no cuenta). */
  async function sale(r: TestRestaurant, cents: number, voided = false) {
    const cash = await cashOf(r);
    const seq = Math.floor(Math.random() * 1e6);
    const s = await prisma.sale.create({
      data: {
        restaurantId: r.id,
        clientId: randomUUID(),
        cashSessionId: cash.id,
        number: `001-001-${String(seq).padStart(9, '0')}`,
        sequential: seq,
        status: voided ? 'ANULADA' : 'VENDIDA',
        customerIdType: 'CONSUMIDOR_FINAL',
        customerIdNumber: '9999999999999',
        customerName: 'Consumidor final',
        ivaRateBp: 1500,
        pricesIncludeIva: true,
        grossCents: cents,
        baseCents: cents,
        ivaCents: 0,
        totalCents: cents,
        taxBreakdown: [],
        createdById: r.cashier.id,
      },
    });
    await prisma.salePayment.create({
      data: {
        restaurantId: r.id,
        saleId: s.id,
        cashSessionId: cash.id,
        method: 'EFECTIVO',
        amountCents: cents,
        createdById: r.cashier.id,
      },
    });
  }

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'localA');
    b = await createTestRestaurant(prisma, 'localB');
    c = await createTestRestaurant(prisma, 'localC');
    await prisma.restaurant.update({ where: { id: b.id }, data: { businessType: 'TIENDA' } });
    accountId = (await prisma.user.findUniqueOrThrow({ where: { id: a.owner.id } })).accountId!;

    // El dueño de A también es dueño de B: su usuario de B se une a la misma cuenta.
    const orphan = (await prisma.user.findUniqueOrThrow({ where: { id: b.owner.id } })).accountId!;
    ownerB = (
      await prisma.user.update({
        where: { id: b.owner.id },
        data: {
          accountId,
          pinHash: await hashSecret('9100'),
          pinLookup: pinLookup(pepper, b.id, '9100'),
        },
      })
    ).id;
    await prisma.account.delete({ where: { id: orphan } });

    await paidBill(a, 2000);
    await paidBill(a, 1000);
    await sale(b, 500);
    await sale(b, 9999, true);
    await paidBill(c, 77777);
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id, b.id, c.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('entra una vez y recibe la lista de sus locales (no los de otro dueño)', async () => {
    const res = await login({ restaurantId: a.id });
    expect(res.user).toMatchObject({ restaurantId: a.id, id: a.owner.id, accountId });
    expect(res.locales).toEqual([
      expect.objectContaining({ id: a.id, businessType: 'RESTAURANTE', suspended: false }),
      expect.objectContaining({ id: b.id, businessType: 'TIENDA', suspended: false }),
    ]);
    const me = (await http().get('/api/auth/me').set(bearer(res.accessToken)).expect(200))
      .body as MeResponse;
    expect(me.locales.map((l) => l.id)).toEqual([a.id, b.id]);

    // No puede pedir entrar a un local que no es suyo.
    await http()
      .post('/api/auth/login')
      .send({ email: a.owner.email, password: a.owner.password, restaurantId: c.id })
      .expect(403);
  });

  it('cambia de local sin volver a iniciar sesión y vuelve al último usado', async () => {
    const s = await login({ restaurantId: a.id });
    const sw = (
      await http()
        .post('/api/auth/switch')
        .set(bearer(s.accessToken))
        .send({ restaurantId: b.id, refreshToken: s.refreshToken })
        .expect(200)
    ).body as LoginResponse;
    expect(sw.user).toMatchObject({ id: ownerB, restaurantId: b.id, accountId });

    const me = (await http().get('/api/auth/me').set(bearer(sw.accessToken)).expect(200))
      .body as MeResponse;
    expect(me.restaurant).toMatchObject({ id: b.id, businessType: 'TIENDA' });

    // El refresh anterior quedó cerrado; el nuevo sí renueva y sigue siendo de B.
    await http().post('/api/auth/refresh').send({ refreshToken: s.refreshToken }).expect(401);
    const renewed = (
      await http().post('/api/auth/refresh').send({ refreshToken: sw.refreshToken }).expect(200)
    ).body as LoginResponse;
    expect(renewed.user).toMatchObject({ restaurantId: b.id, accountId });

    // Sin indicar local, el login abre el último usado (B).
    expect((await login()).user.restaurantId).toBe(b.id);
  });

  it('con el token de B solo se ven datos de B (el aislamiento no cambia)', async () => {
    const s = await login({ restaurantId: b.id });
    const users = (await http().get('/api/users').set(bearer(s.accessToken)).expect(200))
      .body as UserDto[];
    const ids = users.map((u) => u.id);
    expect(ids).toContain(ownerB);
    expect(ids).not.toContain(a.owner.id);
    expect(ids).not.toContain(a.waiter.id);
    await http().get(`/api/users/${a.waiter.id}`).set(bearer(s.accessToken)).expect(404);
  });

  it('no cambia a un local ajeno, con un refresh ajeno ni desde una sesión con PIN', async () => {
    const s = await login({ restaurantId: a.id });
    await http()
      .post('/api/auth/switch')
      .set(bearer(s.accessToken))
      .send({ restaurantId: c.id, refreshToken: s.refreshToken })
      .expect(403);

    // El refresh debe ser el de esta misma sesión.
    const other = await loginOwner(app, c);
    await http()
      .post('/api/auth/switch')
      .set(bearer(s.accessToken))
      .send({ restaurantId: b.id, refreshToken: other.refreshToken })
      .expect(401);

    // Con PIN en un dispositivo de A el dueño no puede saltar a B ni ver el consolidado.
    const { deviceToken } = await linkDevice(app, s.accessToken, 'Caja A');
    const pin = (await loginPin(app, deviceToken, a.owner.pin).expect(200)).body as LoginResponse;
    expect(pin.user.accountId ?? null).toBeNull();
    await http()
      .post('/api/auth/switch')
      .set(bearer(pin.accessToken))
      .send({ restaurantId: b.id, refreshToken: pin.refreshToken })
      .expect(403);
    await http()
      .get(`/api/reports/consolidated?from=${today}&to=${today}`)
      .set(bearer(pin.accessToken))
      .expect(403);
  });

  it('un local suspendido no deja entrar ni cambiar a él, pero el login abre otro', async () => {
    await prisma.restaurant.update({ where: { id: b.id }, data: { suspendedAt: new Date() } });
    try {
      const s = await login();
      expect(s.user.restaurantId).toBe(a.id);
      expect(s.locales?.find((l) => l.id === b.id)?.suspended).toBe(true);
      await http()
        .post('/api/auth/switch')
        .set(bearer(s.accessToken))
        .send({ restaurantId: b.id, refreshToken: s.refreshToken })
        .expect(403);
    } finally {
      await prisma.restaurant.update({ where: { id: b.id }, data: { suspendedAt: null } });
    }
  });

  it('el consolidado suma solo los locales de su cuenta', async () => {
    const s = await login({ restaurantId: a.id });
    const r = (
      await http()
        .get(`/api/reports/consolidated?from=${today}&to=${today}`)
        .set(bearer(s.accessToken))
        .expect(200)
    ).body as ConsolidatedReportDto;
    expect(r.locales.map((l) => l.id)).toEqual([a.id, b.id]);
    expect(r.locales[0]).toMatchObject({ salesCents: 3000, orders: 2, avgTicketCents: 1500 });
    expect(r.locales[0]!.byMethod).toEqual({ EFECTIVO: 0, TARJETA: 3000, TRANSFERENCIA: 0 });
    // La venta anulada no cuenta.
    expect(r.locales[1]).toMatchObject({ salesCents: 500, orders: 1 });
    expect(r.locales[1]!.byMethod).toEqual({ EFECTIVO: 500, TARJETA: 0, TRANSFERENCIA: 0 });
    expect(r.totals).toEqual({ salesCents: 3500, orders: 3, avgTicketCents: 1167 });
    expect(r.daily).toEqual([
      { date: today, salesCents: 3500, byLocal: { [a.id]: 3000, [b.id]: 500 } },
    ]);
    expect(JSON.stringify(r)).not.toContain(c.id);

    // El dueño de C (otra cuenta) solo ve su local.
    const other = await loginOwner(app, c);
    const rc = (
      await http()
        .get(`/api/reports/consolidated?from=${today}&to=${today}`)
        .set(bearer(other.accessToken))
        .expect(200)
    ).body as ConsolidatedReportDto;
    expect(rc.locales.map((l) => l.id)).toEqual([c.id]);
    expect(rc.totals.salesCents).toBe(77777);
  });

  it('otro dueño puede sumar la cuenta a su local, pero no cambiarle la clave ni el correo', async () => {
    const other = await loginOwner(app, c);
    const added = (
      await http()
        .post('/api/users')
        .set(bearer(other.accessToken))
        .send({ name: 'Socio', role: 'DUENO', email: a.owner.email, password: 'IntentoRobo2026' })
        .expect(201)
    ).body as UserDto;
    expect(added.email).toBe(a.owner.email);
    // La clave de la cuenta no cambió.
    await http()
      .post('/api/auth/login')
      .send({ email: a.owner.email, password: 'IntentoRobo2026' })
      .expect(401);

    await http()
      .patch(`/api/users/${added.id}`)
      .set(bearer(other.accessToken))
      .send({ password: 'IntentoRobo2026' })
      .expect(403);
    await http()
      .patch(`/api/users/${added.id}`)
      .set(bearer(other.accessToken))
      .send({ email: `robo-${randomUUID().slice(0, 8)}@test.local` })
      .expect(403);
    // Pero sí puede quitarle el acceso a SU local.
    await http()
      .patch(`/api/users/${added.id}`)
      .set(bearer(other.accessToken))
      .send({ active: false })
      .expect(200);
    expect((await login()).locales?.map((l) => l.id)).toEqual([a.id, b.id]);

    // El propio dueño sí cambia su clave desde cualquiera de sus locales; vale para todos.
    const own = await login({ restaurantId: b.id });
    await http()
      .patch(`/api/users/${ownerB}`)
      .set(bearer(own.accessToken))
      .send({ password: 'NuevaClave2026' })
      .expect(200);
    const again = (
      await http()
        .post('/api/auth/login')
        .send({ email: a.owner.email, password: 'NuevaClave2026', restaurantId: a.id })
        .expect(200)
    ).body as LoginResponse;
    expect(again.user.restaurantId).toBe(a.id);
    a.owner.password = 'NuevaClave2026';
  });
});

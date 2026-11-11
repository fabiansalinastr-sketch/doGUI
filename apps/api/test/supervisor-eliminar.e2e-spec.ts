import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { type DeleteResult, type DishDto, type UserDto } from '@dogui/shared';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import {
  bootApp,
  createTestRestaurant,
  deleteRestaurants,
  linkDevice,
  loginOwner,
  loginPin,
  sessionsFor,
  type TestRestaurant,
} from './helpers';

type Sessions = Awaited<ReturnType<typeof sessionsFor>>;

describe('Supervisor y eliminar usuarios/platos (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let r: TestRestaurant;
  let s: Sessions;
  let deviceToken = '';
  let supervisor = '';
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  let station = '';
  let category = '';
  let table = '';

  beforeAll(async () => {
    app = await bootApp();
    r = await createTestRestaurant(prisma, 'supervisor');
    s = await sessionsFor(app, r);
    deviceToken = (await linkDevice(app, (await loginOwner(app, r)).accessToken)).deviceToken;
    const post = (path: string, body: object) =>
      http()
        .post(path)
        .set(bearer(s.owner))
        .send(body)
        .expect(201)
        .then((res) => res.body.id as string);
    station = await post('/api/stations', { name: 'Cocina' });
    category = await post('/api/categories', { name: 'Platos' });
    table = await post('/api/tables', { name: 'Mesa 1', capacity: 4 });
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [r.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('el dueño crea un supervisor que entra con PIN', async () => {
    await http()
      .post('/api/users')
      .set(bearer(s.owner))
      .send({ name: 'Sara Supervisora', role: 'SUPERVISOR', pin: '7777' })
      .expect(201);
    const res = await loginPin(app, deviceToken, '7777').expect(200);
    expect(res.body.user.role).toBe('SUPERVISOR');
    supervisor = res.body.accessToken as string;
  });

  it('maneja mesas y cocina, pero no caja, menú ni administración', async () => {
    const dish = (
      await http()
        .post('/api/dishes')
        .set(bearer(s.owner))
        .send({ name: 'Seco', stationId: station, categoryId: category, priceCents: 600 })
        .expect(201)
    ).body as DishDto;
    // Mesas y pedidos (como mesero)
    await http().get('/api/tables/overview').set(bearer(supervisor)).expect(200);
    const order = await http()
      .post('/api/orders')
      .set(bearer(supervisor))
      .send({
        clientId: randomUUID(),
        roundClientId: randomUUID(),
        tableId: table,
        items: [{ clientId: randomUUID(), dishId: dish.id, quantity: 1 }],
      })
      .expect(201);
    // Cocina (como cocina) y marcar agotado
    await http().get(`/api/kds/stations/${station}/tickets`).set(bearer(supervisor)).expect(200);
    await http()
      .patch(`/api/dishes/${dish.id}/availability`)
      .set(bearer(supervisor))
      .send({ available: true })
      .expect(200);
    // Puede cancelar un plato ya en preparación (supervisa la cocina)
    const itemId = order.body.items[0].id as string;
    await prisma.orderItem.update({ where: { id: itemId }, data: { status: 'EN_PREPARACION' } });
    await http()
      .post(`/api/order-items/${itemId}/cancel`)
      .set(bearer(supervisor))
      .send({ reason: 'Se quemó' })
      .expect(200);
    // Nada de caja, menú, usuarios, ajustes ni reportes
    await http().get('/api/cash-sessions/current').set(bearer(supervisor)).expect(403);
    await http().post('/api/dishes').set(bearer(supervisor)).send({}).expect(403);
    await http().get('/api/users').set(bearer(supervisor)).expect(403);
    await http().get('/api/restaurant/settings').set(bearer(supervisor)).expect(403);
    await http().get('/api/reports/live').set(bearer(supervisor)).expect(403);
  });

  it('eliminar plato: sin ventas se borra; vendido queda oculto y se recupera', async () => {
    const make = async (name: string) =>
      (
        await http()
          .post('/api/dishes')
          .set(bearer(s.owner))
          .send({ name, stationId: station, categoryId: category, priceCents: 100 })
          .expect(201)
      ).body as DishDto;
    const nuevo = await make('Nunca vendido');
    const del1 = (
      await http().post(`/api/dishes/${nuevo.id}/delete`).set(bearer(s.owner)).expect(200)
    ).body as DeleteResult;
    expect(del1.result).toBe('BORRADO');
    expect(await prisma.dish.count({ where: { id: nuevo.id } })).toBe(0);

    const seco = await prisma.dish.findFirstOrThrow({
      where: { restaurantId: r.id, name: 'Seco' },
    });
    const del2 = (
      await http().post(`/api/dishes/${seco.id}/delete`).set(bearer(s.owner)).expect(200)
    ).body as DeleteResult;
    expect(del2.result).toBe('OCULTO');
    const menu = await http().get('/api/menu').set(bearer(s.waiter)).expect(200);
    expect(menu.text).not.toContain('"Seco"');
    const back = (
      await http().post(`/api/dishes/${seco.id}/undelete`).set(bearer(s.owner)).expect(200)
    ).body as DishDto;
    expect(back).toMatchObject({ deletedAt: null });
    expect(back.archivedAt).not.toBeNull();
    await http().post(`/api/dishes/${seco.id}/delete`).set(bearer(s.waiter)).expect(403);
  });

  it('eliminar usuario: sin historial se borra; con historial se oculta sin PIN', async () => {
    const nuevo = (
      await http()
        .post('/api/users')
        .set(bearer(s.owner))
        .send({ name: 'Nunca trabajó', role: 'MESERO', pin: '6060' })
        .expect(201)
    ).body as UserDto;
    expect(
      (
        (await http().delete(`/api/users/${nuevo.id}`).set(bearer(s.owner)).expect(200))
          .body as DeleteResult
      ).result,
    ).toBe('BORRADO');

    // El supervisor ya tomó un pedido: tiene historial.
    const sup = await prisma.user.findFirstOrThrow({
      where: { restaurantId: r.id, role: 'SUPERVISOR' },
    });
    expect(
      (
        (await http().delete(`/api/users/${sup.id}`).set(bearer(s.owner)).expect(200))
          .body as DeleteResult
      ).result,
    ).toBe('OCULTO');
    await loginPin(app, deviceToken, '7777').expect(401);
    // El PIN queda libre para otra persona.
    await http()
      .post('/api/users')
      .set(bearer(s.owner))
      .send({ name: 'Otra persona', role: 'COCINA', pin: '7777' })
      .expect(201);
    const list = (await http().get('/api/users').set(bearer(s.owner)).expect(200))
      .body as UserDto[];
    expect(list.find((u) => u.id === sup.id)).toMatchObject({ active: false, hasPin: false });
    expect(list.find((u) => u.id === sup.id)!.deletedAt).not.toBeNull();

    // No se puede eliminar a uno mismo.
    await http().delete(`/api/users/${r.owner.id}`).set(bearer(s.owner)).expect(400);
    const restored = (
      await http().post(`/api/users/${sup.id}/restore`).set(bearer(s.owner)).expect(200)
    ).body as UserDto;
    expect(restored).toMatchObject({ deletedAt: null, active: false });
  });
});

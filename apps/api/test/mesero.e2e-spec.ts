import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { type DishDto, type PopularDishesResponse } from '@dogui/shared';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import {
  bootApp,
  createTestRestaurant,
  deleteRestaurants,
  sessionsFor,
  type TestRestaurant,
} from './helpers';

/** Ayudas para el mesero: platos más pedidos y opciones rápidas por plato. */
describe('Mesero más rápido (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let r: TestRestaurant;
  let t: Awaited<ReturnType<typeof sessionsFor>>;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await bootApp();
    r = await createTestRestaurant(prisma, 'mesero');
    t = await sessionsFor(app, r);
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [r.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('opciones rápidas por plato y platos más pedidos en orden', async () => {
    const owner = { Authorization: `Bearer ${t.owner}` };
    const id = (res: request.Response) => (res.body as { id: string }).id;
    const st = id(await http().post('/api/stations').set(owner).send({ name: 'Cocina' }));
    const cat = id(await http().post('/api/categories').set(owner).send({ name: 'Platos' }));
    const dish = async (name: string, quickNotes?: string[]) =>
      (
        await http()
          .post('/api/dishes')
          .set(owner)
          .send({ name, priceCents: 500, stationId: st, categoryId: cat, quickNotes })
          .expect(201)
      ).body as DishDto;
    const churrasco = await dish('Churrasco', [' Término medio ', 'Bien cocido', '']);
    const jugo = await dish('Jugo');
    const sopa = await dish('Sopa');
    expect(churrasco.quickNotes).toEqual(['Término medio', 'Bien cocido']);
    await http()
      .patch(`/api/dishes/${jugo.id}`)
      .set(owner)
      .send({ quickNotes: Array.from({ length: 9 }, (_, i) => `x${i}`) })
      .expect(400);

    const mesa = id(await http().post('/api/tables').set(owner).send({ name: 'M1', capacity: 4 }));
    const line = (dishId: string, quantity: number) => ({
      clientId: randomUUID(),
      dishId,
      quantity,
    });
    await http()
      .post('/api/orders')
      .set('Authorization', `Bearer ${t.waiter}`)
      .send({
        clientId: randomUUID(),
        roundClientId: randomUUID(),
        tableId: mesa,
        items: [line(jugo.id, 5), line(churrasco.id, 2), line(sopa.id, 1)],
      })
      .expect(201);

    const pop = (
      await http().get('/api/menu/popular').set('Authorization', `Bearer ${t.waiter}`).expect(200)
    ).body as PopularDishesResponse;
    expect(pop.dishIds).toEqual([jugo.id, churrasco.id, sopa.id]);

    // Un plato archivado deja de aparecer.
    await http()
      .delete(`/api/dishes/${sopa.id}`)
      .set(owner)
      .expect((res) => expect([200, 204]).toContain(res.status));
    const pop2 = (
      await http().get('/api/menu/popular').set('Authorization', `Bearer ${t.waiter}`).expect(200)
    ).body as PopularDishesResponse;
    expect(pop2.dishIds).not.toContain(sopa.id);
  });
});

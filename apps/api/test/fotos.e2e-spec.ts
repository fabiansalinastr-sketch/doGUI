import { type INestApplication } from '@nestjs/common';
import { type DishDto, type MediaUploadResponse } from '@dogui/shared';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import {
  bootApp,
  createTestRestaurant,
  deleteRestaurants,
  sessionsFor,
  type TestRestaurant,
} from './helpers';

// PNG de 1×1 píxel.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

/** Fotos de platos subidas desde la app. */
describe('Fotos de platos (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let r: TestRestaurant;
  let t: Awaited<ReturnType<typeof sessionsFor>>;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await bootApp();
    r = await createTestRestaurant(prisma, 'fotos');
    t = await sessionsFor(app, r);
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [r.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('el dueño sube una foto y cualquiera la ve por su enlace (con caché larga)', async () => {
    const up = (
      await http()
        .post('/api/media')
        .set('Authorization', `Bearer ${t.owner}`)
        .attach('foto', PNG, { filename: 'plato.png', contentType: 'image/png' })
        .expect(201)
    ).body as MediaUploadResponse;
    expect(up.url).toBe(`/api/media/${up.id}`);

    const img = await http().get(up.url).expect(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.headers['cache-control']).toContain('immutable');
    expect(Buffer.from(img.body as Buffer).equals(PNG)).toBe(true);

    // Y se puede usar como foto de un plato.
    const owner = { Authorization: `Bearer ${t.owner}` };
    const st = (await http().post('/api/stations').set(owner).send({ name: 'Cocina' }).expect(201))
      .body as { id: string };
    const cat = (
      await http().post('/api/categories').set(owner).send({ name: 'Platos' }).expect(201)
    ).body as { id: string };
    const dish = (
      await http()
        .post('/api/dishes')
        .set(owner)
        .send({
          name: 'Ceviche',
          priceCents: 900,
          stationId: st.id,
          categoryId: cat.id,
          photoUrl: up.url,
        })
        .expect(201)
    ).body as DishDto;
    expect(dish.photoUrl).toBe(up.url);

    for (const bad of [
      'http://inseguro.test/foto.jpg',
      'javascript:alert(1)',
      '/api/media/../../etc',
    ]) {
      await http().patch(`/api/dishes/${dish.id}`).set(owner).send({ photoUrl: bad }).expect(400);
    }
    await http()
      .patch(`/api/dishes/${dish.id}`)
      .set(owner)
      .send({ photoUrl: 'https://fotos.test/ceviche.jpg' })
      .expect(200);
  });

  it('rechaza archivos que no son imágenes aunque digan serlo', async () => {
    await http()
      .post('/api/media')
      .set('Authorization', `Bearer ${t.owner}`)
      .attach('foto', Buffer.from('<script>alert(1)</script>'), {
        filename: 'foto.jpg',
        contentType: 'image/jpeg',
      })
      .expect(400);
  });

  it('rechaza fotos demasiado pesadas y a quien no es dueño', async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(950 * 1024)]);
    const res = await http()
      .post('/api/media')
      .set('Authorization', `Bearer ${t.owner}`)
      .attach('foto', big, { filename: 'grande.png', contentType: 'image/png' });
    expect([400, 413]).toContain(res.status);

    await http()
      .post('/api/media')
      .set('Authorization', `Bearer ${t.waiter}`)
      .attach('foto', PNG, { filename: 'plato.png', contentType: 'image/png' })
      .expect(403);
    await http().get('/api/media/no-es-un-id').expect(400);
  });
});

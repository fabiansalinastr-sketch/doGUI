import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { type ProductDto, type PublicStoreDto } from '@dogui/shared';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import {
  bootApp,
  createTestRestaurant,
  deleteRestaurants,
  sessionsFor,
  type TestRestaurant,
} from './helpers';

describe('Tienda: varias fotos por producto (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let owner = '';
  let slug = '';
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  const media = () => `/api/media/${randomUUID()}`;
  const catalog = async () =>
    ((await http().get(`/api/tienda-publica/${slug}`).expect(200)).body as PublicStoreDto).products;

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'fotos');
    await prisma.restaurant.update({
      where: { id: a.id },
      data: { businessType: 'TIENDA', tiendaOnline: true },
    });
    slug = (await prisma.restaurant.findUniqueOrThrow({ where: { id: a.id } })).slug;
    owner = (await sessionsFor(app, a)).owner;
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('guarda las fotos extra en orden, las edita y la tienda online las muestra', async () => {
    const main = media();
    const extras = [media(), 'https://example.com/b.jpg'];
    const p = (
      await http()
        .post('/api/products')
        .set(bearer(owner))
        .send({
          name: 'Blusa',
          priceCents: 1800,
          sizes: [],
          colors: [],
          photoUrl: main,
          extraPhotos: extras,
        })
        .expect(201)
    ).body as ProductDto;
    expect(p.extraPhotos).toEqual(extras);

    let shown = (await catalog()).find((x) => x.id === p.id)!;
    expect(shown.photoUrl).toBe(main);
    expect(shown.extraPhotos).toEqual(extras);

    // Sin foto principal, la primera extra hace de portada en la tienda.
    const edited = (
      await http()
        .patch(`/api/products/${p.id}`)
        .set(bearer(owner))
        .send({ photoUrl: null, extraPhotos: [extras[1]] })
        .expect(200)
    ).body as ProductDto;
    expect(edited.photoUrl).toBeNull();
    expect(edited.extraPhotos).toEqual([extras[1]]);
    shown = (await catalog()).find((x) => x.id === p.id)!;
    expect(shown.photoUrl).toBe(extras[1]);
    expect(shown.extraPhotos).toEqual([]);

    // Editar otra cosa no borra las fotos.
    const renamed = (
      await http()
        .patch(`/api/products/${p.id}`)
        .set(bearer(owner))
        .send({ name: 'Blusa lino' })
        .expect(200)
    ).body as ProductDto;
    expect(renamed.extraPhotos).toEqual([extras[1]]);
  });

  it('rechaza más de 5 fotos extra y enlaces que no son https ni de doGui', async () => {
    const send = (extraPhotos: unknown) =>
      http()
        .post('/api/products')
        .set(bearer(owner))
        .send({
          name: `P ${randomUUID().slice(0, 4)}`,
          priceCents: 100,
          sizes: [],
          colors: [],
          extraPhotos,
        });
    await send(Array.from({ length: 6 }, media)).expect(400);
    await send(['http://example.com/a.jpg']).expect(400);
    await send(['javascript:alert(1)']).expect(400);
    await send('https://example.com/a.jpg').expect(400);
    await send(Array.from({ length: 5 }, media)).expect(201);
  });
});

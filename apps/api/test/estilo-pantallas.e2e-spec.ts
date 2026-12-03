import { type INestApplication } from '@nestjs/common';
import { type MeResponse, type PublicStoreDto, type RestaurantSettingsDto } from '@dogui/shared';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import {
  bootApp,
  createTestRestaurant,
  deleteRestaurants,
  sessionsFor,
  type TestRestaurant,
} from './helpers';

type Sessions = Awaited<ReturnType<typeof sessionsFor>>;

describe('Estilo de las pantallas y de la tienda online (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let sa: Sessions;
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  const me = async (t: string) =>
    ((await http().get('/api/auth/me').set(bearer(t)).expect(200)).body as MeResponse).restaurant;

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'estilo');
    sa = await sessionsFor(app, a);
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('por defecto Grafito con el naranja de doGui', async () => {
    expect(await me(sa.cashier)).toMatchObject({ appTheme: 'GRAFITO', brandColor: null });
  });

  it('solo el dueño lo cambia y el estilo debe existir', async () => {
    await http()
      .patch('/api/restaurant/settings')
      .set(bearer(sa.cashier))
      .send({ appTheme: 'NOCHE' })
      .expect(403);
    await http()
      .patch('/api/restaurant/settings')
      .set(bearer(sa.owner))
      .send({ appTheme: 'ARCOIRIS' })
      .expect(400);
  });

  it('todo el personal recibe el estilo y el color de la marca solo si se activa', async () => {
    const s = (
      await http()
        .patch('/api/restaurant/settings')
        .set(bearer(sa.owner))
        .send({ appTheme: 'NOCHE', cartaColor: '#2b7de9' })
        .expect(200)
    ).body as RestaurantSettingsDto;
    expect(s).toMatchObject({ appTheme: 'NOCHE', appBrand: false });
    expect(await me(sa.waiter)).toMatchObject({ appTheme: 'NOCHE', brandColor: null });

    await http()
      .patch('/api/restaurant/settings')
      .set(bearer(sa.owner))
      .send({ appBrand: true })
      .expect(200);
    expect(await me(sa.cashier)).toMatchObject({ appTheme: 'NOCHE', brandColor: '#2b7de9' });
  });

  it('la tienda online usa el estilo de la carta', async () => {
    await prisma.restaurant.update({
      where: { id: a.id },
      data: { businessType: 'TIENDA', tiendaOnline: true },
    });
    await http()
      .patch('/api/restaurant/settings')
      .set(bearer(sa.owner))
      .send({ cartaStyle: 'MARMOL' })
      .expect(200);
    const slug = (await prisma.restaurant.findUniqueOrThrow({ where: { id: a.id } })).slug;
    const store = (await http().get(`/api/tienda-publica/${slug}`).expect(200))
      .body as PublicStoreDto;
    expect(store).toMatchObject({ style: 'MARMOL', color: '#2b7de9' });
  });
});

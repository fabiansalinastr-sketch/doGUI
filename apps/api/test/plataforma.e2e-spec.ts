import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  type LiveReportDto,
  type LoginResponse,
  type MeResponse,
  type MenuResponse,
} from '@dogui/shared';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { createRestaurant } from '../src/admin/restaurants';
import { bootApp, createTestRestaurant, deleteRestaurants, type TestRestaurant } from './helpers';

/** Alta de restaurantes nuevos para vender doGui a varios clientes. */
describe('Alta de restaurantes (e2e)', () => {
  const prisma = new PrismaClient();
  const pepper = process.env.AUTH_PIN_PEPPER!;
  let app: INestApplication;
  let other: TestRestaurant;
  const created: string[] = [];
  const tag = randomUUID().slice(0, 8);
  const http = () => request(app.getHttpServer());

  async function create(overrides: { name?: string; email?: string; password?: string } = {}) {
    const r = await createRestaurant(
      prisma,
      {
        name: overrides.name ?? `El Dorado ${tag}`,
        ruc: '0991234578001',
        owner: {
          name: 'Ana Pérez',
          email: overrides.email ?? `ana-${randomUUID().slice(0, 8)}@eldorado.test`,
          password: overrides.password,
          pin: '4321',
        },
      },
      pepper,
    );
    created.push(r.restaurantId);
    return r;
  }

  beforeAll(async () => {
    app = await bootApp();
    other = await createTestRestaurant(prisma, 'plataforma');
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [...created, other.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('crea un restaurante vacío y su dueño puede entrar con la contraseña temporal', async () => {
    const r = await create();
    expect(r.generatedPassword).toMatch(/^.{12}$/);

    const login = (
      await http()
        .post('/api/auth/login')
        .send({ email: r.ownerEmail, password: r.generatedPassword })
        .expect(200)
    ).body as LoginResponse;
    expect(login.user).toMatchObject({ role: 'DUENO', name: 'Ana Pérez' });
    const auth = { Authorization: `Bearer ${login.accessToken}` };
    const me = (await http().get('/api/auth/me').set(auth).expect(200)).body as MeResponse;
    expect(me.restaurant.name).toBe(`El Dorado ${tag}`);
    const menu = (await http().get('/api/menu').set(auth).expect(200)).body as MenuResponse;
    expect(menu).toMatchObject({ stations: [], categories: [] });
    expect((await http().get('/api/tables').set(auth).expect(200)).body).toEqual([]);
    const users = (await http().get('/api/users').set(auth).expect(200)).body as unknown[];
    expect(users).toHaveLength(1);
    const live = (await http().get('/api/reports/live').set(auth).expect(200))
      .body as LiveReportDto;
    expect(live).toMatchObject({ salesCents: 0, totalTables: 0, stations: [] });

    // Configuración por defecto (IVA 15 %, servicio 10 %) y RUC para los comprobantes.
    const restaurant = await prisma.restaurant.findUniqueOrThrow({ where: { id: r.restaurantId } });
    expect(restaurant).toMatchObject({
      ivaRateBp: 1500,
      serviceRateBp: 1000,
      ruc: '0991234578001',
    });
  });

  it('respeta la contraseña elegida y el PIN del dueño', async () => {
    const r = await create({ name: `Otro ${tag}`, password: 'ClaveSegura2026' });
    expect(r.generatedPassword).toBeNull();
    await http()
      .post('/api/auth/login')
      .send({ email: r.ownerEmail, password: 'ClaveSegura2026' })
      .expect(200);
    const owner = await prisma.user.findUniqueOrThrow({ where: { id: r.ownerId } });
    expect(owner.pinLookup).not.toBeNull();
  });

  it('genera identificadores únicos y un correo repetido agrega el local a su cuenta', async () => {
    const first = await create({ name: `Doble ${tag}`, password: 'ClaveSegura2026' });
    const second = await create({ name: `Doble ${tag}` });
    expect(second.slug).toBe(`${first.slug}-2`);
    expect(first.joinedExistingAccount).toBe(false);

    // Mismo correo: no se crea otra cuenta ni cambia la clave (aunque se indique otra).
    const third = await create({ email: first.ownerEmail, password: 'OtraClave2026' });
    expect(third).toMatchObject({ joinedExistingAccount: true, generatedPassword: null });
    const login = (
      await http()
        .post('/api/auth/login')
        .send({ email: first.ownerEmail, password: 'ClaveSegura2026' })
        .expect(200)
    ).body as LoginResponse;
    expect(login.locales?.map((l) => l.id).sort()).toEqual(
      [first.restaurantId, third.restaurantId].sort(),
    );
    await http()
      .post('/api/auth/login')
      .send({ email: first.ownerEmail, password: 'OtraClave2026' })
      .expect(401);
    expect(await prisma.account.count({ where: { email: first.ownerEmail } })).toBe(1);
  });

  it('el dueño nuevo no ve nada de otros restaurantes', async () => {
    const r = await create({ name: `Aislado ${tag}`, password: 'ClaveSegura2026' });
    const { accessToken } = (
      await http()
        .post('/api/auth/login')
        .send({ email: r.ownerEmail, password: 'ClaveSegura2026' })
        .expect(200)
    ).body as LoginResponse;
    const users = (
      await http().get('/api/users').set('Authorization', `Bearer ${accessToken}`).expect(200)
    ).body as { id: string }[];
    expect(users.map((u) => u.id)).toEqual([r.ownerId]);
  });

  it('borrar un restaurante no toca a los demás', async () => {
    const r = await create({ name: `Borrar ${tag}` });
    await deleteRestaurants(prisma, [r.restaurantId]);
    expect(await prisma.restaurant.findUnique({ where: { id: r.restaurantId } })).toBeNull();
    expect(await prisma.restaurant.findUnique({ where: { id: other.id } })).not.toBeNull();
    expect(await prisma.user.count({ where: { restaurantId: other.id } })).toBe(4);
  });
});

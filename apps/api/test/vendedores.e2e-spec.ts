import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  type PlatformCreateRestaurantResponse,
  type PlatformLoginResponse,
  type PlatformOverviewDto,
  type SellerDto,
} from '@dogui/shared';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { upsertPlatformAdmin } from '../src/admin/crear-admin';
import { bootApp, deleteRestaurants } from './helpers';

/** Vendedores de doGui: código único, negocios a su nombre y sus números. */
describe('Vendedores (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let token: string;
  const created: string[] = [];
  const sellerIds: string[] = [];
  const email = `admin-${randomUUID().slice(0, 8)}@dogui.test`;
  const password = 'ClaveAdmin-2026';
  const http = () => request(app.getHttpServer());
  const asAdmin = () => ({ Authorization: `Bearer ${token}` });
  const newSeller = async (body: object) => {
    const s = (
      await http().post('/api/plataforma/vendedores').set(asAdmin()).send(body).expect(201)
    ).body as SellerDto;
    sellerIds.push(s.id);
    return s;
  };
  const newBusiness = async (sellerId?: string) => {
    const r = (
      await http()
        .post('/api/plataforma/restaurantes')
        .set(asAdmin())
        .send({
          name: `Taller ${randomUUID().slice(0, 6)}`,
          ownerName: 'Luis Vera',
          ownerEmail: `luis-${randomUUID().slice(0, 8)}@taller.test`,
          sellerId,
        })
        .expect(201)
    ).body as PlatformCreateRestaurantResponse;
    created.push(r.restaurantId);
    return r;
  };
  const sellers = async () =>
    (await http().get('/api/plataforma/vendedores').set(asAdmin()).expect(200)).body as SellerDto[];

  beforeAll(async () => {
    app = await bootApp();
    await upsertPlatformAdmin(prisma, { name: 'Admin doGui', email, password });
    token = (
      (await http().post('/api/plataforma/login').send({ email, password }).expect(200))
        .body as PlatformLoginResponse
    ).accessToken;
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, created);
    await prisma.seller.deleteMany({ where: { id: { in: sellerIds } } });
    await prisma.platformAdmin.deleteMany({ where: { email } });
    await prisma.$disconnect();
    await app.close();
  });

  it('crea vendedores con un código único a partir del nombre', async () => {
    const a = await newSeller({
      name: 'Ángela Ortiz',
      phone: '0991234567',
      email: 'Angela@Ventas.test',
    });
    expect(a.code).toMatch(/^ANG[A-Z2-9]{3}$/);
    expect(a).toMatchObject({ email: 'angela@ventas.test', active: true });
    expect(a.stats).toEqual({ businesses: 0, trial: 0, paying: 0, mrrCents: 0 });
    const b = await newSeller({ name: 'Ángela Ortiz' });
    expect(b.code).not.toBe(a.code);
    await http().post('/api/plataforma/vendedores').set(asAdmin()).send({ name: 'A' }).expect(400);
    await http()
      .post('/api/plataforma/vendedores')
      .set(asAdmin())
      .send({ name: 'Pedro', email: 'no-es-correo' })
      .expect(400);
    await http().get('/api/plataforma/vendedores').expect(401);
  });

  it('el negocio creado con un vendedor queda a su nombre y suma en sus números', async () => {
    const s = await newSeller({ name: 'Marco Ruiz' });
    const r = await newBusiness(s.id);
    const overview = (await http().get('/api/plataforma/resumen').set(asAdmin()).expect(200))
      .body as PlatformOverviewDto;
    expect(overview.restaurants.find((x) => x.id === r.restaurantId)!.seller).toEqual({
      id: s.id,
      name: 'Marco Ruiz',
      code: s.code,
    });
    expect((await sellers()).find((x) => x.id === s.id)!.stats).toMatchObject({
      businesses: 1,
      trial: 1,
      paying: 0,
    });

    // Paga el mes: pasa de prueba a pagando y suma $20 al ingreso mensual del vendedor.
    await http()
      .post(`/api/plataforma/restaurantes/${r.restaurantId}/pagos`)
      .set(asAdmin())
      .send({ plan: 'MENSUAL', method: 'TRANSFERENCIA' })
      .expect(201);
    expect((await sellers()).find((x) => x.id === s.id)!.stats).toMatchObject({
      businesses: 1,
      trial: 0,
      paying: 1,
      mrrCents: 2000,
    });
  });

  it('se puede cambiar o quitar el vendedor de un negocio; queda registrado', async () => {
    const s1 = await newSeller({ name: 'Sofía Paz' });
    const s2 = await newSeller({ name: 'Raúl Paz' });
    const r = await newBusiness(s1.id);
    const put = (sellerId: string | null) =>
      http()
        .put(`/api/plataforma/restaurantes/${r.restaurantId}/vendedor`)
        .set(asAdmin())
        .send({ sellerId });
    await put(s2.id).expect(204);
    expect(
      (await prisma.restaurant.findUniqueOrThrow({ where: { id: r.restaurantId } })).sellerId,
    ).toBe(s2.id);
    await put(null).expect(204);
    expect(
      (await prisma.restaurant.findUniqueOrThrow({ where: { id: r.restaurantId } })).sellerId,
    ).toBeNull();
    const events = await prisma.domainEvent.findMany({
      where: { restaurantId: r.restaurantId, type: 'plataforma.vendedor_asignado' },
    });
    expect(events).toHaveLength(2);
    await put('no-es-uuid').expect(400);
    await put(randomUUID()).expect(404);
  });

  it('un vendedor inactivo no recibe negocios nuevos, pero conserva los suyos', async () => {
    const s = await newSeller({ name: 'Inés Lara' });
    const r = await newBusiness(s.id);
    const off = (
      await http()
        .patch(`/api/plataforma/vendedores/${s.id}`)
        .set(asAdmin())
        .send({ active: false, phone: '0987654321' })
        .expect(200)
    ).body as SellerDto;
    expect(off).toMatchObject({ active: false, phone: '0987654321' });
    expect(off.stats.businesses).toBe(1);
    expect(
      (await prisma.restaurant.findUniqueOrThrow({ where: { id: r.restaurantId } })).sellerId,
    ).toBe(s.id);

    const before = await prisma.restaurant.count();
    await http()
      .post('/api/plataforma/restaurantes')
      .set(asAdmin())
      .send({
        name: `Panadería ${randomUUID().slice(0, 6)}`,
        ownerName: 'Eva',
        ownerEmail: `eva-${randomUUID().slice(0, 8)}@pan.test`,
        sellerId: s.id,
      })
      .expect(400);
    expect(await prisma.restaurant.count()).toBe(before);
  });
});

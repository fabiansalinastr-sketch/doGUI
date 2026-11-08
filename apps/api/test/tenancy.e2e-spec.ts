import { type INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { runWithTenant, TenantContextMissingError } from '../src/tenancy/tenant-context';
import { TenantPrismaService } from '../src/tenancy/tenant-prisma.service';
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
 * Requisito: un usuario jamás puede ver ni modificar datos de otro restaurante.
 * A y B tienen empleados con el MISMO PIN para comprobar que el PIN solo vale en su restaurante.
 */
describe('Aislamiento entre restaurantes (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let b: TestRestaurant;
  let tokenA: string;
  let deviceA: { deviceToken: string; device: { id: string } };
  let deviceB: { deviceToken: string; device: { id: string } };
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'A', { waiter: '1234' });
    b = await createTestRestaurant(prisma, 'B', { waiter: '1234' });
    tokenA = (await loginOwner(app, a)).accessToken;
    deviceA = await linkDevice(app, tokenA, 'Dispositivo A');
    deviceB = await linkDevice(app, (await loginOwner(app, b)).accessToken, 'Dispositivo B');
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id, b.id]);
    await prisma.$disconnect();
    await app.close();
  });

  describe('API HTTP', () => {
    it('el listado de usuarios solo trae los del propio restaurante', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/users')
        .set(bearer(tokenA))
        .expect(200);
      const ids = (res.body as { id: string }[]).map((u) => u.id);
      expect(ids).toEqual(expect.arrayContaining([a.owner.id, a.waiter.id, a.cashier.id]));
      expect(ids).not.toContain(b.owner.id);
      expect(ids).not.toContain(b.waiter.id);
    });

    it('leer un usuario de otro restaurante por id → 404', async () => {
      await request(app.getHttpServer())
        .get(`/api/users/${b.waiter.id}`)
        .set(bearer(tokenA))
        .expect(404);
    });

    it('modificar un usuario de otro restaurante → 404 y no cambia nada', async () => {
      await request(app.getHttpServer())
        .patch(`/api/users/${b.waiter.id}`)
        .set(bearer(tokenA))
        .send({ name: 'Hackeado', active: false })
        .expect(404);
      const stillB = await prisma.user.findUniqueOrThrow({ where: { id: b.waiter.id } });
      expect(stillB).toMatchObject({ name: b.waiter.name, active: true });
    });

    it('los dispositivos de otro restaurante no se ven ni se pueden desvincular', async () => {
      const list = await request(app.getHttpServer())
        .get('/api/devices')
        .set(bearer(tokenA))
        .expect(200);
      const ids = (list.body as { id: string }[]).map((d) => d.id);
      expect(ids).toContain(deviceA.device.id);
      expect(ids).not.toContain(deviceB.device.id);

      await request(app.getHttpServer())
        .delete(`/api/devices/${deviceB.device.id}`)
        .set(bearer(tokenA))
        .expect(404);
      const dev = await prisma.device.findUniqueOrThrow({ where: { id: deviceB.device.id } });
      expect(dev.revokedAt).toBeNull();
    });

    it('el mismo PIN en dos restaurantes entra a la persona de SU restaurante', async () => {
      const inA = await loginPin(app, deviceA.deviceToken, '1234').expect(200);
      const inB = await loginPin(app, deviceB.deviceToken, '1234').expect(200);
      expect(inA.body.user).toMatchObject({ id: a.waiter.id, restaurantId: a.id });
      expect(inB.body.user).toMatchObject({ id: b.waiter.id, restaurantId: b.id });
    });

    it('/auth/me nunca devuelve otro restaurante', async () => {
      const me = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set(bearer(tokenA))
        .expect(200);
      expect(me.body.restaurant.id).toBe(a.id);
    });
  });

  describe('capa de datos (TenantPrismaService)', () => {
    let tp: TenantPrismaService;
    const ctxA = () => ({
      restaurantId: a.id,
      userId: a.owner.id,
      role: 'DUENO' as const,
      deviceId: null,
    });

    beforeAll(() => {
      tp = app.get(TenantPrismaService);
    });

    it('sin usuario en contexto, cualquier consulta falla (cerrado por defecto)', async () => {
      await expect(tp.db.user.findMany()).rejects.toThrow(TenantContextMissingError);
    });

    it('findMany sin filtros solo ve su restaurante', async () => {
      const users = await runWithTenant(ctxA(), () => tp.db.user.findMany());
      expect(users.length).toBeGreaterThan(0);
      expect(users.every((u) => u.restaurantId === a.id)).toBe(true);
    });

    it('findUnique por id de otro restaurante devuelve null', async () => {
      const u = await runWithTenant(ctxA(), () =>
        tp.db.user.findUnique({ where: { id: b.owner.id } }),
      );
      expect(u).toBeNull();
    });

    it('updateMany/deleteMany no tocan otro restaurante', async () => {
      const { count } = await runWithTenant(ctxA(), () =>
        tp.db.user.updateMany({ where: { id: b.owner.id }, data: { name: 'X' } }),
      );
      expect(count).toBe(0);
      const del = await runWithTenant(ctxA(), () =>
        tp.db.device.deleteMany({ where: { id: deviceB.device.id } }),
      );
      expect(del.count).toBe(0);
    });

    it('create fija el restaurante del contexto aunque no se indique', async () => {
      const st = await runWithTenant(ctxA(), () =>
        tp.db.station.create({ data: { name: 'Bar' } as never }),
      );
      expect(st.restaurantId).toBe(a.id);
    });

    it('no se puede leer el restaurante B ni siquiera pidiéndolo por id', async () => {
      await expect(
        runWithTenant(ctxA(), () => tp.db.restaurant.findUnique({ where: { id: b.id } })),
      ).rejects.toThrow(/otro restaurante/);
    });
  });
});

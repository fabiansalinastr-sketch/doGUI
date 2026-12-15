import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient, type Role } from '@prisma/client';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { hashSecret, pinLookup } from '../src/auth/crypto';

export async function bootApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  return app;
}

export interface TestUser {
  id: string;
  name: string;
  role: Role;
  pin: string;
  email?: string;
  password?: string;
}

export interface TestRestaurant {
  id: string;
  name: string;
  owner: TestUser;
  waiter: TestUser;
  cashier: TestUser;
  cook: TestUser;
}

const PASSWORD = 'Prueba-2026!';

/** Restaurante aislado para un test: dueño (correo+clave), mesero y cajero (PIN). */
export async function createTestRestaurant(
  prisma: PrismaClient,
  label: string,
  pins: { owner?: string; waiter?: string; cashier?: string; cook?: string } = {},
): Promise<TestRestaurant> {
  const pepper = process.env.AUTH_PIN_PEPPER!;
  const tag = randomUUID().slice(0, 8);
  const restaurant = await prisma.restaurant.create({
    data: { slug: `test-${label}-${tag}`, name: `Test ${label} ${tag}` },
  });
  const make = async (role: Role, name: string, pin: string, email?: string): Promise<TestUser> => {
    const u = await prisma.user.create({
      data: {
        restaurantId: restaurant.id,
        name,
        role,
        accountId: email
          ? (
              await prisma.account.create({
                data: { email, name, passwordHash: await hashSecret(PASSWORD) },
              })
            ).id
          : null,
        pinHash: await hashSecret(pin),
        pinLookup: pinLookup(pepper, restaurant.id, pin),
      },
    });
    return { id: u.id, name, role, pin, email, password: email ? PASSWORD : undefined };
  };
  return {
    id: restaurant.id,
    name: restaurant.name,
    owner: await make('DUENO', `Dueño ${label}`, pins.owner ?? '9000', `dueno-${tag}@test.local`),
    waiter: await make('MESERO', `Mesero ${label}`, pins.waiter ?? '1000'),
    cashier: await make('CAJERO', `Cajero ${label}`, pins.cashier ?? '5000'),
    cook: await make('COCINA', `Cocina ${label}`, pins.cook ?? '3000'),
  };
}

export { deleteRestaurants } from '../src/admin/restaurants';

export async function loginOwner(app: INestApplication, r: TestRestaurant) {
  const res = await request(app.getHttpServer())
    .post('/api/auth/login')
    .send({ email: r.owner.email, password: r.owner.password })
    .expect(200);
  return res.body as { accessToken: string; refreshToken: string };
}

export async function linkDevice(app: INestApplication, ownerToken: string, name = 'Tablet test') {
  const res = await request(app.getHttpServer())
    .post('/api/auth/devices')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ name })
    .expect(201);
  return res.body as { deviceToken: string; device: { id: string } };
}

export function loginPin(app: INestApplication, deviceToken: string, pin: string) {
  return request(app.getHttpServer()).post('/api/auth/pin').send({ deviceToken, pin });
}

/** Tokens de acceso de todos los roles de un restaurante (vincula un dispositivo de prueba). */
export async function sessionsFor(app: INestApplication, r: TestRestaurant) {
  const owner = (await loginOwner(app, r)).accessToken;
  const { deviceToken } = await linkDevice(app, owner, `Dispositivo ${r.name}`);
  const pin = async (u: TestUser) =>
    ((await loginPin(app, deviceToken, u.pin).expect(200)).body as { accessToken: string })
      .accessToken;
  return {
    owner,
    waiter: await pin(r.waiter),
    cashier: await pin(r.cashier),
    cook: await pin(r.cook),
  };
}

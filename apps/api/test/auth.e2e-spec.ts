import { type INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import {
  bootApp,
  createTestRestaurant,
  deleteRestaurants,
  linkDevice,
  loginOwner,
  loginPin,
  type TestRestaurant,
} from './helpers';

describe('Autenticación y roles (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let r: TestRestaurant;
  let http: ReturnType<typeof request>;
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    app = await bootApp();
    http = request(app.getHttpServer());
    r = await createTestRestaurant(prisma, 'auth');
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [r.id]);
    await prisma.$disconnect();
    await app.close();
  });

  describe('dueño con correo y contraseña', () => {
    it('inicia sesión y obtiene su perfil y el restaurante', async () => {
      const { accessToken } = await loginOwner(app, r);
      const me = await http.get('/api/auth/me').set(bearer(accessToken)).expect(200);
      expect(me.body.user).toMatchObject({ id: r.owner.id, role: 'DUENO', deviceId: null });
      expect(me.body.restaurant).toMatchObject({ id: r.id, ivaRateBp: 1500 });
    });

    it('contraseña incorrecta → 401 con mensaje en español', async () => {
      const res = await http
        .post('/api/auth/login')
        .send({ email: r.owner.email, password: 'mala' })
        .expect(401);
      expect(res.body.message).toBe('Correo o contraseña incorrectos.');
    });

    it('correo inexistente → mismo mensaje (no revela si existe)', async () => {
      const res = await http
        .post('/api/auth/login')
        .send({ email: 'nadie@test.local', password: 'x' })
        .expect(401);
      expect(res.body.message).toBe('Correo o contraseña incorrectos.');
    });

    it('datos inválidos → 400 con detalle por campo', async () => {
      const res = await http.post('/api/auth/login').send({ email: 'no-es-correo' }).expect(400);
      expect(res.body.details.email).toContain('Ingresa un correo válido.');
    });
  });

  describe('rutas protegidas', () => {
    it('sin token → 401', async () => {
      const res = await http.get('/api/users').expect(401);
      expect(res.body.message).toBe('Debes iniciar sesión.');
    });

    it('token alterado → 401', async () => {
      const { accessToken } = await loginOwner(app, r);
      await http
        .get('/api/auth/me')
        .set(bearer(`${accessToken}x`))
        .expect(401);
    });
  });

  describe('PIN en dispositivo vinculado', () => {
    let deviceToken: string;

    beforeAll(async () => {
      const { accessToken } = await loginOwner(app, r);
      deviceToken = (await linkDevice(app, accessToken, 'Celular meseros')).deviceToken;
    });

    it('el mesero entra con su PIN', async () => {
      const res = await loginPin(app, deviceToken, r.waiter.pin).expect(200);
      expect(res.body.user).toMatchObject({ id: r.waiter.id, role: 'MESERO' });
      expect(res.body.user.deviceId).toBeTruthy();
    });

    it('sin dispositivo vinculado no se puede entrar con PIN', async () => {
      const res = await loginPin(app, 'x'.repeat(43), r.waiter.pin).expect(401);
      expect(res.body.message).toMatch(/no está vinculado/);
    });

    it('un mesero no puede administrar usuarios (403)', async () => {
      const { body } = await loginPin(app, deviceToken, r.waiter.pin).expect(200);
      const res = await http.get('/api/users').set(bearer(body.accessToken)).expect(403);
      expect(res.body.message).toBe('Tu rol no tiene permiso para realizar esta acción.');
    });

    it('un cajero no puede vincular dispositivos (403)', async () => {
      const { body } = await loginPin(app, deviceToken, r.cashier.pin).expect(200);
      await http
        .post('/api/auth/devices')
        .set(bearer(body.accessToken))
        .send({ name: 'X' })
        .expect(403);
    });

    it('5 PIN incorrectos bloquean el dispositivo, incluso para el PIN correcto', async () => {
      const { accessToken } = await loginOwner(app, r);
      const { deviceToken: dt } = await linkDevice(app, accessToken, 'Para bloqueo');
      for (let i = 0; i < 4; i++) await loginPin(app, dt, '0001').expect(401);
      const fifth = await loginPin(app, dt, '0001').expect(429);
      expect(fifth.body.message).toMatch(/Demasiados intentos/);
      await loginPin(app, dt, r.waiter.pin).expect(429);
      // El bloqueo es del dispositivo: otro dispositivo sigue funcionando.
      await loginPin(app, deviceToken, r.waiter.pin).expect(200);
    });

    it('desvincular el dispositivo cierra sus sesiones e impide el PIN', async () => {
      const { accessToken } = await loginOwner(app, r);
      const { deviceToken: dt, device } = await linkDevice(app, accessToken, 'A desvincular');
      const session = await loginPin(app, dt, r.cashier.pin).expect(200);

      await http.delete(`/api/devices/${device.id}`).set(bearer(accessToken)).expect(204);

      await loginPin(app, dt, r.cashier.pin).expect(401);
      await http
        .post('/api/auth/refresh')
        .send({ refreshToken: session.body.refreshToken })
        .expect(401);
    });
  });

  describe('refresh y logout', () => {
    it('el refresh rota: el nuevo funciona y el viejo ya no', async () => {
      const first = await loginOwner(app, r);
      const second = await http
        .post('/api/auth/refresh')
        .send({ refreshToken: first.refreshToken })
        .expect(200);
      expect(second.body.refreshToken).not.toBe(first.refreshToken);
      await http.get('/api/auth/me').set(bearer(second.body.accessToken)).expect(200);

      await http.post('/api/auth/refresh').send({ refreshToken: first.refreshToken }).expect(401);
      // Reuso dentro de la ventana de gracia: no revoca la sesión nueva.
      await http
        .post('/api/auth/refresh')
        .send({ refreshToken: second.body.refreshToken })
        .expect(200);
    });

    it('logout invalida el refresh', async () => {
      const s = await loginOwner(app, r);
      await http.post('/api/auth/logout').send({ refreshToken: s.refreshToken }).expect(204);
      await http.post('/api/auth/refresh').send({ refreshToken: s.refreshToken }).expect(401);
    });
  });

  describe('gestión de usuarios (dueño)', () => {
    let token: string;
    let deviceToken: string;

    beforeAll(async () => {
      token = (await loginOwner(app, r)).accessToken;
      deviceToken = (await linkDevice(app, token)).deviceToken;
    });

    it('crea un empleado con PIN y este puede entrar', async () => {
      const res = await http
        .post('/api/users')
        .set(bearer(token))
        .send({ name: 'Nueva Cocinera', role: 'COCINA', pin: '7777' })
        .expect(201);
      expect(res.body).toMatchObject({ role: 'COCINA', hasPin: true, hasPassword: false });
      expect(res.body).not.toHaveProperty('pinHash');
      const login = await loginPin(app, deviceToken, '7777').expect(200);
      expect(login.body.user.id).toBe(res.body.id);
    });

    it('no permite repetir un PIN dentro del restaurante (409)', async () => {
      const res = await http
        .post('/api/users')
        .set(bearer(token))
        .send({ name: 'Repetido', role: 'MESERO', pin: r.waiter.pin })
        .expect(409);
      expect(res.body.message).toMatch(/PIN ya lo usa otra persona/);
    });

    it('un empleado necesita PIN; el dueño necesita correo y contraseña', async () => {
      await http
        .post('/api/users')
        .set(bearer(token))
        .send({ name: 'Sin PIN', role: 'MESERO' })
        .expect(400);
      await http
        .post('/api/users')
        .set(bearer(token))
        .send({ name: 'Otro dueño', role: 'DUENO', pin: '4321' })
        .expect(400);
    });

    it('desactivar a un usuario cierra sus sesiones y le impide entrar', async () => {
      const created = await http
        .post('/api/users')
        .set(bearer(token))
        .send({ name: 'Temporal', role: 'MESERO', pin: '6060' })
        .expect(201);
      const session = await loginPin(app, deviceToken, '6060').expect(200);

      await http
        .patch(`/api/users/${created.body.id}`)
        .set(bearer(token))
        .send({ active: false })
        .expect(200);

      await http
        .post('/api/auth/refresh')
        .send({ refreshToken: session.body.refreshToken })
        .expect(401);
      await loginPin(app, deviceToken, '6060').expect(401);
    });

    it('el dueño no puede desactivarse a sí mismo', async () => {
      await http
        .patch(`/api/users/${r.owner.id}`)
        .set(bearer(token))
        .send({ active: false })
        .expect(400);
    });
  });
});

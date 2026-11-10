import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { type AddressInfo } from 'node:net';
import { PrismaClient } from '@prisma/client';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import {
  bootApp,
  createTestRestaurant,
  deleteRestaurants,
  sessionsFor,
  type TestRestaurant,
} from './helpers';

/**
 * Robustez: datos malformados en TODAS las rutas que reciben datos. Ninguna debe responder 500
 * (error interno) ni dejar ver detalles del servidor: lo correcto es 400/401/403/404/409.
 */
describe('Robustez ante datos malformados (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let r: TestRestaurant;
  let t: Awaited<ReturnType<typeof sessionsFor>>;
  const u = randomUUID();

  const garbage: unknown[] = [
    null,
    [],
    'texto',
    42,
    { a: { b: { c: [1, 2, 3] } } },
    { id: 'x'.repeat(5000) },
    { items: 'no-es-lista', quantity: -1, priceCents: 1e20, name: { $gt: '' } },
    { __proto__: { admin: true }, constructor: { prototype: { x: 1 } } },
    { email: "' OR 1=1 --", password: ['a'], pin: { length: 4 } },
    { payments: [{ method: 'BITCOIN', amountCents: -5 }], customer: 'x' },
    { from: '2026-13-45', to: 'mañana', guestName: 7, extraStationIds: 'x' },
  ];

  const routes: { method: 'post' | 'patch' | 'get'; path: string; as: keyof typeof t | null }[] = [
    { method: 'post', path: '/api/auth/login', as: null },
    { method: 'post', path: '/api/auth/pin', as: null },
    { method: 'post', path: '/api/auth/refresh', as: null },
    { method: 'post', path: '/api/plataforma/login', as: null },
    { method: 'post', path: '/api/auth/devices', as: 'owner' },
    { method: 'post', path: '/api/stations', as: 'owner' },
    { method: 'patch', path: `/api/stations/${u}`, as: 'owner' },
    { method: 'post', path: '/api/categories', as: 'owner' },
    { method: 'post', path: '/api/dishes', as: 'owner' },
    { method: 'patch', path: `/api/dishes/${u}`, as: 'owner' },
    { method: 'patch', path: `/api/dishes/${u}/availability`, as: 'cook' },
    { method: 'post', path: '/api/tables', as: 'owner' },
    { method: 'patch', path: '/api/restaurant/settings', as: 'owner' },
    { method: 'post', path: '/api/stations/reorder', as: 'owner' },
    { method: 'post', path: '/api/categories/reorder', as: 'owner' },
    { method: 'post', path: '/api/dishes/reorder', as: 'owner' },
    { method: 'post', path: '/api/tables/reorder', as: 'owner' },
    { method: 'patch', path: `/api/tables/${u}`, as: 'owner' },
    { method: 'post', path: `/api/dishes/${u}/restore`, as: 'owner' },
    { method: 'post', path: '/api/plataforma/restaurantes', as: null },
    { method: 'post', path: '/api/users', as: 'owner' },
    { method: 'patch', path: `/api/users/${u}`, as: 'owner' },
    { method: 'post', path: '/api/orders', as: 'waiter' },
    { method: 'post', path: `/api/orders/${u}/rounds`, as: 'waiter' },
    { method: 'post', path: `/api/orders/${u}/move`, as: 'waiter' },
    { method: 'post', path: `/api/orders/${u}/guest-name`, as: 'waiter' },
    { method: 'post', path: `/api/order-items/${u}/cancel`, as: 'cashier' },
    { method: 'post', path: '/api/order-items/deliver', as: 'waiter' },
    { method: 'post', path: '/api/kds/items/status', as: 'cook' },
    { method: 'post', path: '/api/kds/items/undo', as: 'cook' },
    { method: 'post', path: '/api/cash-sessions/open', as: 'cashier' },
    { method: 'post', path: `/api/cash-sessions/${u}/close`, as: 'cashier' },
    { method: 'post', path: `/api/orders/${u}/bills`, as: 'cashier' },
    { method: 'post', path: `/api/bills/${u}/discount`, as: 'cashier' },
    { method: 'post', path: `/api/bills/${u}/pay`, as: 'cashier' },
    { method: 'get', path: '/api/customers/lookup?q=%00%27%22', as: 'cashier' },
    { method: 'get', path: '/api/reports/period?from=x&to=y', as: 'owner' },
    { method: 'get', path: '/api/cash-sessions?limite=-99999999999', as: 'cashier' },
    { method: 'get', path: '/api/kds/stations/no-es-uuid/tickets', as: 'cook' },
    { method: 'get', path: '/api/orders/no-es-uuid', as: 'waiter' },
  ];

  beforeAll(async () => {
    app = await bootApp();
    await app.listen(0);
    r = await createTestRestaurant(prisma, 'robustez');
    t = await sessionsFor(app, r);
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [r.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it.each(routes)('$method $path nunca responde 500', async ({ method, path, as }) => {
    const bodies = method === 'get' ? [undefined] : garbage;
    for (const body of bodies) {
      let req = request(app.getHttpServer())[method](path);
      if (as) req = req.set('Authorization', `Bearer ${t[as]}`);
      if (body !== undefined)
        req = req.set('Content-Type', 'application/json').send(JSON.stringify(body));
      const res = await req;
      if (res.status >= 500) {
        throw new Error(
          `${method.toUpperCase()} ${path} con ${JSON.stringify(body)?.slice(0, 80)} → ${res.status} ${res.text.slice(0, 200)}`,
        );
      }
      // Nunca se filtran detalles internos.
      expect(res.text).not.toMatch(/prisma|stack|at \w+ \(|node_modules|SELECT /i);
    }
  });

  it('un JSON roto devuelve 400, no 500', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": "a@b.c", "password":');
    expect(res.status).toBe(400);
  });

  it('un cuerpo de más de 100 KB se rechaza', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ email: 'a@b.c', password: 'x'.repeat(200_000) }));
    expect(res.status).toBe(413);
  });

  it('un dispositivo no puede abrir más de 30 conexiones en vivo', async () => {
    const url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    const sockets: Socket[] = [];
    const open = () =>
      new Promise<Socket>((resolve) => {
        const s = io(url, {
          auth: { token: t.waiter },
          transports: ['websocket'],
          forceNew: true,
          reconnection: false,
        });
        sockets.push(s);
        s.on('connect', () => resolve(s));
        s.on('connect_error', () => resolve(s));
      });
    try {
      for (let k = 0; k < 30; k++) await open();
      const extra = await open();
      await new Promise((r) => setTimeout(r, 300));
      expect(sockets.slice(0, 30).every((s) => s.connected)).toBe(true);
      expect(extra.connected).toBe(false);
    } finally {
      sockets.forEach((s) => s.disconnect());
    }
  });
});

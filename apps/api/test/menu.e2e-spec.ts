import { type AddressInfo } from 'node:net';
import { type INestApplication } from '@nestjs/common';
import { type MenuChangedPayload, type MenuResponse, SocketEvents } from '@dogui/shared';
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

type Sessions = Awaited<ReturnType<typeof sessionsFor>>;

describe('Menú, estaciones, mesas y configuración (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let baseUrl: string;
  let a: TestRestaurant;
  let b: TestRestaurant;
  let sa: Sessions;
  let sb: Sessions;
  const sockets: Socket[] = [];
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());

  /** Conecta un socket autenticado y espera a que esté listo. */
  async function connect(token?: string): Promise<Socket> {
    const s = io(baseUrl, {
      auth: token ? { token } : {},
      transports: ['websocket'],
      forceNew: true,
    });
    sockets.push(s);
    await new Promise<void>((resolve, reject) => {
      s.on('connect', () => resolve());
      s.on('connect_error', reject);
    });
    // Margen para que el servidor termine de unir el socket a sus salas.
    await new Promise((r) => setTimeout(r, 150));
    return s;
  }

  function nextEvent<T>(s: Socket, event: string, timeoutMs = 2000): Promise<T | 'timeout'> {
    return new Promise((resolve) => {
      const t = setTimeout(() => resolve('timeout'), timeoutMs);
      s.once(event, (payload: T) => {
        clearTimeout(t);
        resolve(payload);
      });
    });
  }

  // Ids creados durante los tests
  let cocinaId: string;
  let parrillaId: string;
  let sopasId: string;
  let bebidasId: string;
  let encebolladoId: string;
  let dishBId: string;

  beforeAll(async () => {
    app = await bootApp();
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    a = await createTestRestaurant(prisma, 'menuA');
    b = await createTestRestaurant(prisma, 'menuB');
    sa = await sessionsFor(app, a);
    sb = await sessionsFor(app, b);

    // Restaurante B: un plato propio para las pruebas de aislamiento.
    const stB = await http().post('/api/stations').set(bearer(sb.owner)).send({ name: 'Cocina' });
    const catB = await http().post('/api/categories').set(bearer(sb.owner)).send({ name: 'Sopas' });
    const dB = await http()
      .post('/api/dishes')
      .set(bearer(sb.owner))
      .send({ name: 'Plato B', categoryId: catB.body.id, stationId: stB.body.id, priceCents: 100 });
    dishBId = dB.body.id;
  });

  afterAll(async () => {
    sockets.forEach((s) => s.disconnect());
    await deleteRestaurants(prisma, [a.id, b.id]);
    await prisma.$disconnect();
    await app.close();
  });

  describe('estaciones y categorías', () => {
    it('el dueño crea estaciones y categorías', async () => {
      cocinaId = (
        await http()
          .post('/api/stations')
          .set(bearer(sa.owner))
          .send({ name: 'Cocina' })
          .expect(201)
      ).body.id;
      parrillaId = (
        await http()
          .post('/api/stations')
          .set(bearer(sa.owner))
          .send({ name: 'Parrilla' })
          .expect(201)
      ).body.id;
      sopasId = (
        await http()
          .post('/api/categories')
          .set(bearer(sa.owner))
          .send({ name: 'Sopas' })
          .expect(201)
      ).body.id;
      bebidasId = (
        await http()
          .post('/api/categories')
          .set(bearer(sa.owner))
          .send({ name: 'Bebidas' })
          .expect(201)
      ).body.id;
    });

    it('nombre duplicado → 409 en español', async () => {
      const res = await http()
        .post('/api/stations')
        .set(bearer(sa.owner))
        .send({ name: 'Cocina' })
        .expect(409);
      expect(res.body.message).toBe('Ya existe una estación con ese nombre.');
    });

    it('un mesero no puede crear estaciones (403)', async () => {
      await http().post('/api/stations').set(bearer(sa.waiter)).send({ name: 'Bar' }).expect(403);
    });

    it('reordenar categorías cambia el orden del menú', async () => {
      await http()
        .post('/api/categories/reorder')
        .set(bearer(sa.owner))
        .send({ ids: [bebidasId, sopasId] })
        .expect(200);
      const cats = (await http().get('/api/categories').set(bearer(sa.owner)).expect(200)).body as {
        id: string;
      }[];
      expect(cats.map((c) => c.id)).toEqual([bebidasId, sopasId]);
    });

    it('reordenar con ids de otro restaurante → error y no cambia nada', async () => {
      const catsB = (await http().get('/api/categories').set(bearer(sb.owner))).body as {
        id: string;
      }[];
      await http()
        .post('/api/categories/reorder')
        .set(bearer(sa.owner))
        .send({ ids: [sopasId, catsB[0]!.id] })
        .expect(400);
      const cats = (await http().get('/api/categories').set(bearer(sa.owner))).body as {
        id: string;
      }[];
      expect(cats.map((c) => c.id)).toEqual([bebidasId, sopasId]);
    });
  });

  describe('platos', () => {
    it('crea un plato con ingredientes y precio en centavos', async () => {
      const res = await http()
        .post('/api/dishes')
        .set(bearer(sa.owner))
        .send({
          name: 'Encebollado',
          description: 'Sopa de albacora',
          ingredients: ['albacora', ' yuca ', ''],
          priceCents: 550,
          categoryId: sopasId,
          stationId: cocinaId,
        })
        .expect(201);
      encebolladoId = res.body.id;
      expect(res.body).toMatchObject({
        priceCents: 550,
        available: true,
        ingredients: ['albacora', 'yuca'],
      });
    });

    it('valida datos con mensajes en español', async () => {
      const res = await http()
        .post('/api/dishes')
        .set(bearer(sa.owner))
        .send({
          name: 'X',
          priceCents: 5.5,
          categoryId: sopasId,
          stationId: cocinaId,
          photoUrl: 'foto.jpg',
        })
        .expect(400);
      expect(res.body.details.name).toContain('El nombre debe tener entre 2 y 80 caracteres.');
      expect(res.body.details.priceCents).toContain(
        'El precio debe estar en centavos (número entero).',
      );
      expect(res.body.details.photoUrl[0]).toMatch(/http/);
    });

    it('no acepta una estación de otro restaurante', async () => {
      const stB = (await http().get('/api/stations').set(bearer(sb.owner))).body as {
        id: string;
      }[];
      const res = await http()
        .post('/api/dishes')
        .set(bearer(sa.owner))
        .send({ name: 'Intruso', priceCents: 100, categoryId: sopasId, stationId: stB[0]!.id })
        .expect(400);
      expect(res.body.message).toBe('La estación elegida no existe.');
    });

    it('el mesero ve el menú con sus platos, pero no puede editarlo', async () => {
      const menu = (await http().get('/api/menu').set(bearer(sa.waiter)).expect(200))
        .body as MenuResponse;
      const sopas = menu.categories.find((c) => c.id === sopasId)!;
      expect(sopas.dishes.map((d) => d.name)).toContain('Encebollado');
      expect(menu.stations.map((s) => s.name)).toEqual(['Cocina', 'Parrilla']);
      await http()
        .patch(`/api/dishes/${encebolladoId}`)
        .set(bearer(sa.waiter))
        .send({ priceCents: 1 })
        .expect(403);
      await http()
        .patch(`/api/dishes/${encebolladoId}/availability`)
        .set(bearer(sa.waiter))
        .send({ available: false })
        .expect(403);
    });

    it('el dueño no puede tocar platos de otro restaurante (404)', async () => {
      await http()
        .patch(`/api/dishes/${dishBId}`)
        .set(bearer(sa.owner))
        .send({ priceCents: 1 })
        .expect(404);
      await http().delete(`/api/dishes/${dishBId}`).set(bearer(sa.owner)).expect(404);
      const dish = await prisma.dish.findUniqueOrThrow({ where: { id: dishBId } });
      expect(dish).toMatchObject({ priceCents: 100, archivedAt: null });
    });

    it('no se puede desactivar una estación con platos', async () => {
      const res = await http()
        .patch(`/api/stations/${cocinaId}`)
        .set(bearer(sa.owner))
        .send({ active: false })
        .expect(409);
      expect(res.body.message).toMatch(/1 plato. Pásalo a otra estación/);
      // Una estación sin platos sí.
      await http()
        .patch(`/api/stations/${parrillaId}`)
        .set(bearer(sa.owner))
        .send({ active: false })
        .expect(200);
      await http()
        .patch(`/api/stations/${parrillaId}`)
        .set(bearer(sa.owner))
        .send({ active: true })
        .expect(200);
    });
  });

  describe('disponibilidad en tiempo real', () => {
    it('cocina agota un plato: el mesero de A recibe el aviso al instante y el de B no', async () => {
      const waiterA = await connect(sa.waiter);
      const waiterB = await connect(sb.waiter);
      const gotA = nextEvent<MenuChangedPayload>(waiterA, SocketEvents.MENU_CHANGED);
      const gotB = nextEvent<MenuChangedPayload>(waiterB, SocketEvents.MENU_CHANGED, 800);

      await http()
        .patch(`/api/dishes/${encebolladoId}/availability`)
        .set(bearer(sa.cook))
        .send({ available: false })
        .expect(200);

      expect(await gotA).toEqual({
        dish: { id: encebolladoId, available: false, archived: false },
      });
      expect(await gotB).toBe('timeout');

      const menu = (await http().get('/api/menu').set(bearer(sa.waiter))).body as MenuResponse;
      const dish = menu.categories.flatMap((c) => c.dishes).find((d) => d.id === encebolladoId)!;
      expect(dish.available).toBe(false);

      const events = await prisma.domainEvent.findMany({
        where: { restaurantId: a.id, type: 'menu.disponibilidad' },
      });
      expect(events).toHaveLength(1);
      expect(events[0]!.actorId).toBe(a.cook.id);
    });

    it('un socket sin token recibe auth.error y se desconecta', async () => {
      const s = io(baseUrl, { transports: ['websocket'], forceNew: true });
      sockets.push(s);
      const err = await nextEvent<{ message: string }>(s, SocketEvents.AUTH_ERROR);
      expect(err).toEqual({ message: 'Tu sesión expiró. Vuelve a iniciar sesión.' });
    });

    it('archivar un plato lo saca del menú', async () => {
      const waiterA = await connect(sa.waiter);
      const got = nextEvent<MenuChangedPayload>(waiterA, SocketEvents.MENU_CHANGED);
      await http().delete(`/api/dishes/${encebolladoId}`).set(bearer(sa.owner)).expect(204);
      expect(await got).toMatchObject({ dish: { id: encebolladoId, archived: true } });
      const menu = (await http().get('/api/menu').set(bearer(sa.waiter))).body as MenuResponse;
      expect(menu.categories.flatMap((c) => c.dishes).map((d) => d.id)).not.toContain(
        encebolladoId,
      );
      // Restaurar lo devuelve.
      await http().post(`/api/dishes/${encebolladoId}/restore`).set(bearer(sa.owner)).expect(200);
    });
  });

  describe('mesas', () => {
    it('el dueño crea y edita mesas; el mesero las ve', async () => {
      const t = await http()
        .post('/api/tables')
        .set(bearer(sa.owner))
        .send({ name: 'Mesa 1', capacity: 4 })
        .expect(201);
      await http()
        .post('/api/tables')
        .set(bearer(sa.owner))
        .send({ name: 'Mesa 1', capacity: 2 })
        .expect(409);
      await http()
        .patch(`/api/tables/${t.body.id}`)
        .set(bearer(sa.owner))
        .send({ capacity: 6 })
        .expect(200);
      const list = (await http().get('/api/tables').set(bearer(sa.waiter)).expect(200)).body as {
        name: string;
        capacity: number;
      }[];
      expect(list).toEqual([expect.objectContaining({ name: 'Mesa 1', capacity: 6 })]);
      await http()
        .post('/api/tables')
        .set(bearer(sa.waiter))
        .send({ name: 'X', capacity: 2 })
        .expect(403);
    });
  });

  describe('configuración', () => {
    it('el dueño cambia IVA, servicio y alerta; valida RUC y teléfono', async () => {
      const bad = await http()
        .patch('/api/restaurant/settings')
        .set(bearer(sa.owner))
        .send({ ruc: '1790011675001', phone: '123' })
        .expect(400);
      expect(bad.body.details.ruc[0]).toMatch(/RUC no es válido/);
      expect(bad.body.details.phone[0]).toMatch(/teléfono no es válido/);

      const ok = await http()
        .patch('/api/restaurant/settings')
        .set(bearer(sa.owner))
        .send({
          ruc: '1790011674001',
          serviceEnabled: false,
          kitchenAlertMinutes: 20,
          ivaRateBp: 1200,
        })
        .expect(200);
      expect(ok.body).toMatchObject({
        serviceEnabled: false,
        kitchenAlertMinutes: 20,
        ivaRateBp: 1200,
      });

      const me = await http().get('/api/auth/me').set(bearer(sa.waiter)).expect(200);
      expect(me.body.restaurant.kitchenAlertMinutes).toBe(20);
      // B no se ve afectado.
      const meB = await http().get('/api/auth/me').set(bearer(sb.waiter)).expect(200);
      expect(meB.body.restaurant.kitchenAlertMinutes).toBe(15);
    });

    it('un cajero no puede ver ni cambiar la configuración (403)', async () => {
      await http().get('/api/restaurant/settings').set(bearer(sa.cashier)).expect(403);
      await http()
        .patch('/api/restaurant/settings')
        .set(bearer(sa.cashier))
        .send({ ivaRateBp: 0 })
        .expect(403);
    });
  });
});

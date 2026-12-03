import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  type CartaDto,
  type CartaRequestDto,
  type OrderDto,
  type TableDto,
  type TableOverviewDto,
  type TableQrListDto,
  type TableRequestDto,
  type TakeawayResponse,
} from '@dogui/shared';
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

/** Carta QR: el cliente pide desde la mesa y el mesero confirma; avisos y pedidos para llevar. */
describe('Carta QR y pedidos para llevar (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let b: TestRestaurant;
  let sa: Sessions;
  let sb: Sessions;
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  const dish = { sopa: '', jugo: '' };
  let mesa1 = '';
  let token = '';
  const device = randomUUID();

  const ask = (body: object, t = token) =>
    http()
      .post(`/api/carta/${t}/solicitudes`)
      .send({ clientId: randomUUID(), deviceKey: device, ...body });
  const pending = async (s = sa.waiter) =>
    (await http().get('/api/table-requests').set(bearer(s)).expect(200)).body as TableRequestDto[];
  const mine = async () =>
    (await http().get(`/api/carta/${token}/solicitudes?dispositivo=${device}`).expect(200))
      .body as CartaRequestDto[];

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'cartaA');
    b = await createTestRestaurant(prisma, 'cartaB');
    sa = await sessionsFor(app, a);
    sb = await sessionsFor(app, b);
    const post = (path: string, body: object) =>
      http()
        .post(path)
        .set(bearer(sa.owner))
        .send(body)
        .expect(201)
        .then((r) => r.body.id as string);
    const st = await post('/api/stations', { name: 'Cocina' });
    const cat = await post('/api/categories', { name: 'Platos' });
    dish.sopa = await post('/api/dishes', {
      name: 'Sopa',
      stationId: st,
      categoryId: cat,
      priceCents: 500,
      ingredients: ['pollo', 'papa'],
    });
    dish.jugo = await post('/api/dishes', {
      name: 'Jugo',
      stationId: st,
      categoryId: cat,
      priceCents: 250,
    });
    mesa1 = await post('/api/tables', { name: 'Mesa 1', capacity: 4 });
    await post('/api/tables', { name: 'Mesa 2', capacity: 2 });
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id, b.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('el dueño obtiene los QR de sus mesas (y nadie más)', async () => {
    const res = (await http().get('/api/tables/qr').set(bearer(sa.owner)).expect(200))
      .body as TableQrListDto;
    expect(res.tables.map((t) => t.tableName)).toEqual(['Mesa 1', 'Mesa 2']);
    token = res.tables[0]!.token;
    expect(token).toMatch(/^[A-Za-z0-9_-]{24}$/);
    await http().get('/api/tables/qr').set(bearer(sa.waiter)).expect(403);
    // Pedirlos otra vez no cambia los códigos ya impresos.
    const again = (await http().get('/api/tables/qr').set(bearer(sa.owner)).expect(200))
      .body as TableQrListDto;
    expect(again.tables[0]!.token).toBe(token);
  });

  it('el cliente abre la carta sin sesión; un código inválido no', async () => {
    const carta = (await http().get(`/api/carta/${token}`).expect(200)).body as CartaDto;
    expect(carta).toMatchObject({ tableName: 'Mesa 1', mode: 'PEDIR', pricesIncludeIva: true });
    expect(carta.categories[0]!.dishes.map((d) => d.name)).toEqual(['Sopa', 'Jugo']);
    expect(carta.categories[0]!.dishes[0]!.ingredients).toEqual(['pollo', 'papa']);
    // No expone datos internos (estaciones, ids de restaurante…).
    expect(JSON.stringify(carta)).not.toMatch(/stationId|restaurantId/);
    await http().get('/api/carta/codigo-que-no-existe-123').expect(404);
    await http().get('/api/carta/x').expect(400);
  });

  it('indicaciones libres del cliente: apagadas por defecto, el dueño las activa', async () => {
    const carta = (await http().get(`/api/carta/${token}`).expect(200)).body as CartaDto;
    expect(carta.allowNotes).toBe(false);
    await http()
      .patch('/api/dishes/' + dish.sopa)
      .set(bearer(sa.owner))
      .send({ quickNotes: ['Sin sal'] })
      .expect(200);
    // Apagadas: del texto que mande el cliente solo quedan las notas rápidas del plato.
    const r = (
      await ask({
        kind: 'PEDIDO',
        items: [{ dishId: dish.sopa, quantity: 1, notes: 'sin sal, tráiganlo rápido' }],
      }).expect(201)
    ).body as CartaRequestDto;
    const row = await prisma.tableRequest.findUniqueOrThrow({ where: { id: r.id } });
    expect((row.items as { notes: string | null }[])[0]!.notes).toBe('Sin sal');
    await http().post(`/api/table-requests/${r.id}/resolve`).set(bearer(sa.waiter)).send({});

    await http()
      .patch('/api/restaurant/settings')
      .set(bearer(sa.waiter))
      .send({ cartaNotes: true })
      .expect(403);
    await http()
      .patch('/api/restaurant/settings')
      .set(bearer(sa.owner))
      .send({ cartaNotes: true })
      .expect(200);
    expect(((await http().get(`/api/carta/${token}`)).body as CartaDto).allowNotes).toBe(true);
  });

  it('el juego «Juega mientras esperas» viene encendido y el dueño lo puede apagar', async () => {
    expect(((await http().get(`/api/carta/${token}`)).body as CartaDto).game).toBe(true);
    await http()
      .patch('/api/restaurant/settings')
      .set(bearer(sa.owner))
      .send({ cartaGame: 'si' })
      .expect(400);
    await http()
      .patch('/api/restaurant/settings')
      .set(bearer(sa.owner))
      .send({ cartaGame: false })
      .expect(200);
    expect(((await http().get(`/api/carta/${token}`)).body as CartaDto).game).toBe(false);
    await http()
      .patch('/api/restaurant/settings')
      .set(bearer(sa.owner))
      .send({ cartaGame: true })
      .expect(200);
  });

  let firstId = '';
  it('pide desde la mesa: queda «recibido» hasta que el mesero confirma', async () => {
    const r = (
      await ask({
        kind: 'PEDIDO',
        guestName: 'Ana',
        items: [
          { dishId: dish.sopa, quantity: 2, notes: 'sin cebolla' },
          { dishId: dish.jugo, quantity: 1 },
        ],
      }).expect(201)
    ).body as CartaRequestDto;
    firstId = r.id;
    expect(r).toMatchObject({
      kind: 'PEDIDO',
      status: 'PENDIENTE',
      stage: 'RECIBIDO',
      totalCents: 1250,
    });

    const list = await pending();
    expect(list).toEqual([
      expect.objectContaining({
        id: r.id,
        tableName: 'Mesa 1',
        guestName: 'Ana',
        totalCents: 1250,
      }),
    ]);
    // Aún no hay pedido ni nada en cocina.
    expect(await prisma.order.count({ where: { restaurantId: a.id } })).toBe(0);
    // El otro restaurante no lo ve ni puede confirmarlo.
    expect(await pending(sb.waiter)).toEqual([]);
    await http().post(`/api/table-requests/${r.id}/confirm`).set(bearer(sb.waiter)).expect(404);
  });

  it('el mesero confirma: se abre la mesa y va a cocina; el cliente ve el avance', async () => {
    await http().post(`/api/table-requests/${firstId}/confirm`).set(bearer(sa.waiter)).expect(204);
    // Dos meseros a la vez: el segundo recibe un aviso, no se duplica.
    await http().post(`/api/table-requests/${firstId}/confirm`).set(bearer(sa.cashier)).expect(409);

    const order = (
      await http().get(`/api/tables/${mesa1}/order`).set(bearer(sa.waiter)).expect(200)
    ).body as OrderDto;
    expect(order.guestName).toBe('Ana');
    expect(order.items.map((i) => [i.dishName, i.quantity, i.notes])).toEqual([
      ['Sopa', 2, 'sin cebolla'],
      ['Jugo', 1, null],
    ]);
    expect((await mine())[0]).toMatchObject({
      id: firstId,
      status: 'CONFIRMADA',
      stage: 'CONFIRMADO',
    });

    await prisma.orderItem.updateMany({ where: { orderId: order.id }, data: { status: 'LISTO' } });
    expect((await mine())[0]!.stage).toBe('EN_CAMINO');
  });

  it('un segundo pedido de la mesa se suma como otra ronda; rechazar avisa al cliente', async () => {
    const second = (
      await ask({ kind: 'PEDIDO', items: [{ dishId: dish.jugo, quantity: 1 }] }).expect(201)
    ).body as CartaRequestDto;
    await http()
      .post(`/api/table-requests/${second.id}/confirm`)
      .set(bearer(sa.waiter))
      .expect(204);
    const order = (
      await http().get(`/api/tables/${mesa1}/order`).set(bearer(sa.waiter)).expect(200)
    ).body as OrderDto;
    expect(order.rounds).toHaveLength(2);

    const third = (
      await ask({ kind: 'PEDIDO', items: [{ dishId: dish.sopa, quantity: 1 }] }).expect(201)
    ).body as CartaRequestDto;
    await http()
      .post(`/api/table-requests/${third.id}/resolve`)
      .set(bearer(sa.waiter))
      .send({ reason: 'Ya no hay sopa' })
      .expect(204);
    expect((await mine()).find((x) => x.id === third.id)).toMatchObject({
      stage: 'RECHAZADO',
      rejectReason: 'Ya no hay sopa',
    });
  });

  it('llamar al mozo y pedir la cuenta: no se repiten mientras no se atienden', async () => {
    const m1 = (await ask({ kind: 'MOZO' }).expect(201)).body as CartaRequestDto;
    const m2 = (await ask({ kind: 'MOZO' }).expect(201)).body as CartaRequestDto;
    expect(m2.id).toBe(m1.id);
    await ask({ kind: 'CUENTA' }).expect(201);
    expect((await pending()).map((x) => x.kind).sort()).toEqual(['CUENTA', 'MOZO']);
    await http()
      .post(`/api/table-requests/${m1.id}/resolve`)
      .set(bearer(sa.cashier))
      .send({})
      .expect(204);
    expect((await pending()).map((x) => x.kind)).toEqual(['CUENTA']);
  });

  it('valida el pedido: agotados, cantidades y límite de pendientes', async () => {
    await ask({ kind: 'PEDIDO', items: [] }).expect(400);
    await ask({ kind: 'PEDIDO', items: [{ dishId: dish.sopa, quantity: 31 }] }).expect(400);
    await ask({ kind: 'PEDIDO', items: [{ dishId: randomUUID(), quantity: 1 }] }).expect(400);
    await http()
      .patch(`/api/dishes/${dish.jugo}`)
      .set(bearer(sa.owner))
      .send({ available: false })
      .expect(200);
    const out = await ask({ kind: 'PEDIDO', items: [{ dishId: dish.jugo, quantity: 1 }] }).expect(
      409,
    );
    expect(out.body.message).toMatch(/Agotado: Jugo/);
    await http()
      .patch(`/api/dishes/${dish.jugo}`)
      .set(bearer(sa.owner))
      .send({ available: true })
      .expect(200);

    for (let i = 0; i < 3; i++) {
      await ask({ kind: 'PEDIDO', items: [{ dishId: dish.sopa, quantity: 1 }] }).expect(201);
    }
    await ask({ kind: 'PEDIDO', items: [{ dishId: dish.sopa, quantity: 1 }] }).expect(409);
    // El reintento del mismo envío no crea otro.
    const clientId = randomUUID();
    await prisma.tableRequest.updateMany({
      where: { restaurantId: a.id, kind: 'PEDIDO', status: 'PENDIENTE' },
      data: { status: 'RECHAZADA' },
    });
    const body = {
      clientId,
      deviceKey: device,
      kind: 'PEDIDO',
      items: [{ dishId: dish.sopa, quantity: 1 }],
    };
    const r1 = await http().post(`/api/carta/${token}/solicitudes`).send(body).expect(201);
    const r2 = await http().post(`/api/carta/${token}/solicitudes`).send(body).expect(201);
    expect(r2.body.id).toBe(r1.body.id);
  });

  it('modo «solo ver» no deja pedir pero sí llamar; «apagada» oculta la carta', async () => {
    await http()
      .patch('/api/restaurant/settings')
      .set(bearer(sa.owner))
      .send({ qrMode: 'VER' })
      .expect(200);
    await ask({ kind: 'PEDIDO', items: [{ dishId: dish.sopa, quantity: 1 }] }).expect(403);
    expect(((await http().get(`/api/carta/${token}`).expect(200)).body as CartaDto).mode).toBe(
      'VER',
    );
    await http()
      .patch('/api/restaurant/settings')
      .set(bearer(sa.owner))
      .send({ qrMode: 'APAGADA' })
      .expect(200);
    await http().get(`/api/carta/${token}`).expect(404);
    await http()
      .patch('/api/restaurant/settings')
      .set(bearer(sa.owner))
      .send({ qrMode: 'PEDIR' })
      .expect(200);
  });

  it('regenerar el QR invalida el código anterior', async () => {
    await http().post(`/api/tables/${mesa1}/qr/regenerate`).set(bearer(sa.owner)).expect(204);
    await http().get(`/api/carta/${token}`).expect(404);
    const res = (await http().get('/api/tables/qr').set(bearer(sa.owner)).expect(200))
      .body as TableQrListDto;
    token = res.tables[0]!.token;
    await http().get(`/api/carta/${token}`).expect(200);
  });

  it('para llevar: mesa interna que solo aparece mientras tiene pedido', async () => {
    const t1 = (await http().post('/api/tables/takeaway').set(bearer(sa.waiter)).expect(200))
      .body as TakeawayResponse;
    expect(t1.tableName).toBe('Para llevar 1');
    // Sin pedido todavía, se vuelve a ofrecer la misma.
    const again = (await http().post('/api/tables/takeaway').set(bearer(sa.cashier)).expect(200))
      .body as TakeawayResponse;
    expect(again.tableId).toBe(t1.tableId);

    await http()
      .post('/api/orders')
      .set(bearer(sa.waiter))
      .send({
        clientId: randomUUID(),
        roundClientId: randomUUID(),
        tableId: t1.tableId,
        guestName: 'Luis (para llevar)',
        items: [{ clientId: randomUUID(), dishId: dish.sopa, quantity: 1 }],
      })
      .expect(201);
    const t2 = (await http().post('/api/tables/takeaway').set(bearer(sa.waiter)).expect(200))
      .body as TakeawayResponse;
    expect(t2.tableName).toBe('Para llevar 2');

    const overview = (await http().get('/api/tables/overview').set(bearer(sa.waiter)).expect(200))
      .body as TableOverviewDto[];
    expect(overview.filter((t) => t.kind === 'LLEVAR').map((t) => t.name)).toEqual([
      'Para llevar 1',
    ]);
    // No aparecen en Administrar → Mesas ni como destino para mover.
    const tables = (await http().get('/api/tables').set(bearer(sa.owner)).expect(200))
      .body as TableDto[];
    expect(tables.map((t) => t.name)).toEqual(['Mesa 1', 'Mesa 2']);
    // Tampoco tienen carta QR.
    await http().get('/api/tables/takeaway').set(bearer(sa.owner)).expect(404);
    await http().post('/api/tables/takeaway').set(bearer(sa.cook)).expect(403);
  });

  it('al cobrar y cerrar la mesa, «Mis pedidos» se vacía y los avisos pendientes desaparecen', async () => {
    await ask({ kind: 'CUENTA' }).expect(201);
    expect((await mine()).length).toBeGreaterThan(0);
    expect((await pending()).some((r) => r.tableName === 'Mesa 1')).toBe(true);
    // Caja cobró: el pedido de la mesa queda cerrado.
    await prisma.order.updateMany({
      where: { tableId: mesa1, status: { not: 'CERRADO' } },
      data: { status: 'CERRADO', closedAt: new Date() },
    });
    expect(await mine()).toEqual([]);
    expect((await pending()).some((r) => r.tableName === 'Mesa 1')).toBe(false);
    // Los siguientes clientes empiezan de cero y sus pedidos sí aparecen.
    await ask({ kind: 'MOZO' }).expect(201);
    expect((await mine()).map((r) => r.kind)).toEqual(['MOZO']);
  });
});

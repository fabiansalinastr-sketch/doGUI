import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  type BillingOverviewDto,
  type CartaDto,
  type DishDto,
  type DishOptionGroup,
  type OrderDto,
  type TableQrListDto,
  type TableRequestDto,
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

/** Opciones del plato: guarnición obligatoria, término y extras con precio. */
describe('Opciones del plato (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let r: TestRestaurant;
  let s: Sessions;
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  let dishId = '';
  let table = '';
  const id = {
    guarnicion: randomUUID(),
    ensalada: randomUUID(),
    patacones: randomUUID(),
    papas: randomUUID(),
    extras: randomUUID(),
    huevo: randomUUID(),
    queso: randomUUID(),
  };
  const groups: DishOptionGroup[] = [
    {
      id: id.guarnicion,
      name: 'Guarnición',
      min: 1,
      max: 1,
      options: [
        { id: id.ensalada, name: 'Ensalada', priceCents: 0, available: true },
        { id: id.patacones, name: 'Patacones', priceCents: 0, available: true },
        { id: id.papas, name: 'Papas', priceCents: 0, available: false },
      ],
    },
    {
      id: id.extras,
      name: 'Extras',
      min: 0,
      max: 2,
      options: [
        { id: id.huevo, name: 'Huevo frito', priceCents: 100, available: true },
        { id: id.queso, name: 'Queso', priceCents: 75, available: true },
      ],
    },
  ];

  const order = (optionIds: string[]) =>
    http()
      .post('/api/orders')
      .set(bearer(s.waiter))
      .send({
        clientId: randomUUID(),
        roundClientId: randomUUID(),
        tableId: table,
        items: [{ clientId: randomUUID(), dishId, quantity: 2, optionIds }],
      });

  beforeAll(async () => {
    app = await bootApp();
    r = await createTestRestaurant(prisma, 'opciones');
    s = await sessionsFor(app, r);
    const post = (path: string, body: object) => http().post(path).set(bearer(s.owner)).send(body);
    const st = (await post('/api/stations', { name: 'Parrilla' }).expect(201)).body.id as string;
    const cat = (await post('/api/categories', { name: 'Carnes' }).expect(201)).body.id as string;
    table = (await post('/api/tables', { name: 'Mesa 1', capacity: 4 }).expect(201)).body
      .id as string;
    const dish = (
      await post('/api/dishes', {
        name: 'Picaña',
        stationId: st,
        categoryId: cat,
        priceCents: 1200,
        optionGroups: groups,
      }).expect(201)
    ).body as DishDto;
    dishId = dish.id;
    expect(dish.optionGroups).toEqual(groups);
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [r.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('rechaza configuraciones incoherentes', async () => {
    const bad = await http()
      .patch(`/api/dishes/${dishId}`)
      .set(bearer(s.owner))
      .send({ optionGroups: [{ ...groups[0], min: 2, max: 1 }] })
      .expect(400);
    expect(JSON.stringify(bad.body)).toMatch(/mínimo/);
  });

  it('sin la guarnición obligatoria no se puede pedir; agotada tampoco', async () => {
    const r1 = await order([]).expect(400);
    expect(r1.body.message).toBe('Picaña: falta elegir guarnición.');
    const r2 = await order([id.papas]).expect(400);
    expect(r2.body.message).toBe('Picaña: «Papas» está agotado.');
    await order([id.ensalada, id.patacones]).expect(400);
  });

  it('el precio suma los extras y cocina, mesa y caja ven las opciones', async () => {
    const res = (await order([id.huevo, id.patacones]).expect(201)).body as OrderDto;
    const item = res.items[0]!;
    expect(item).toMatchObject({
      unitPriceCents: 1300,
      options: 'Patacones · + Huevo frito',
      optionIds: [id.patacones, id.huevo],
    });

    const kds = await http()
      .get(`/api/kds/stations/${item.stationId}/tickets`)
      .set(bearer(s.cook))
      .expect(200);
    expect(JSON.stringify(kds.body)).toContain('Patacones · + Huevo frito');

    await http()
      .post('/api/cash-sessions/open')
      .set(bearer(s.cashier))
      .send({ openingCents: 0 })
      .expect(201);
    const bill = (
      await http()
        .post(`/api/orders/${res.id}/bills`)
        .set(bearer(s.cashier))
        .send({ mode: 'NINGUNA' })
        .expect(200)
    ).body as BillingOverviewDto;
    expect(bill.bills[0]!.grossCents).toBe(2600);
    expect(bill.items[0]).toMatchObject({ options: 'Patacones · + Huevo frito' });
  });

  it('la carta QR muestra las opciones y valida la elección del cliente', async () => {
    const qr = (await http().get('/api/tables/qr').set(bearer(s.owner)).expect(200))
      .body as TableQrListDto;
    const token = qr.tables[0]!.token;
    const carta = (await http().get(`/api/carta/${token}`).expect(200)).body as CartaDto;
    expect(carta.categories[0]!.dishes[0]!.optionGroups).toHaveLength(2);

    const ask = (optionIds: string[]) =>
      http()
        .post(`/api/carta/${token}/solicitudes`)
        .send({
          clientId: randomUUID(),
          deviceKey: randomUUID(),
          kind: 'PEDIDO',
          items: [{ dishId, quantity: 1, optionIds }],
        });
    expect((await ask([]).expect(400)).body.message).toBe('Picaña: falta elegir guarnición.');
    await ask([id.ensalada, id.queso]).expect(201);

    const pending = (await http().get('/api/table-requests').set(bearer(s.waiter)).expect(200))
      .body as TableRequestDto[];
    expect(pending[0]!.items[0]).toMatchObject({
      options: 'Ensalada · + Queso',
      unitPriceCents: 1275,
      available: true,
    });
    expect(pending[0]!.totalCents).toBe(1275);

    await http()
      .post(`/api/table-requests/${pending[0]!.id}/confirm`)
      .set(bearer(s.waiter))
      .expect(204);
    const o = (await http().get(`/api/tables/${table}/order`).set(bearer(s.waiter)).expect(200))
      .body as OrderDto;
    expect(o.items.map((i) => i.options)).toContain('Ensalada · + Queso');
  });
});

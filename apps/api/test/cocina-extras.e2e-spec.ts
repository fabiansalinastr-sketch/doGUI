import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { type DishCostDto, type DishOptionGroup, type IngredientDto } from '@dogui/shared';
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

describe('Inventario de cocina: extras y guarniciones con receta (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let s: Sessions;
  let dishId = '';
  let station = '';
  let huevo: IngredientDto;
  let papa: IngredientDto;
  let pollo: IngredientDto;
  let tables = 0;
  const id = {
    guarnicion: randomUUID(),
    arroz: randomUUID(),
    papas: randomUUID(),
    extras: randomUUID(),
    huevo: randomUUID(),
  };
  const groups: DishOptionGroup[] = [
    {
      id: id.guarnicion,
      name: 'Guarnición',
      min: 1,
      max: 1,
      options: [
        { id: id.arroz, name: 'Arroz', priceCents: 0, available: true },
        { id: id.papas, name: 'Papas fritas', priceCents: 0, available: true },
      ],
    },
    {
      id: id.extras,
      name: 'Extras',
      min: 0,
      max: 1,
      options: [{ id: id.huevo, name: 'Huevo frito', priceCents: 115, available: true }],
    },
  ];
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  const stock = async (i: IngredientDto) =>
    (await prisma.ingredient.findUniqueOrThrow({ where: { id: i.id } })).stock;
  const ingredient = async (name: string, unit: string, cost: number) =>
    (
      await http()
        .post('/api/kitchen/ingredients')
        .set(bearer(s.owner))
        .send({ name, unit, costPerBigUnitCents: cost })
        .expect(201)
    ).body as IngredientDto;
  const order = async (optionIds: string[], quantity = 1) => {
    const tableId = (
      await http()
        .post('/api/tables')
        .set(bearer(s.owner))
        .send({ name: `Mesa ${++tables}`, capacity: 4 })
        .expect(201)
    ).body.id as string;
    await http()
      .post('/api/orders')
      .set(bearer(s.waiter))
      .send({
        clientId: randomUUID(),
        roundClientId: randomUUID(),
        tableId,
        items: [{ clientId: randomUUID(), dishId, quantity, optionIds }],
      })
      .expect(201);
  };

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'extrasA');
    s = await sessionsFor(app, a);
    const post = (path: string, body: object) =>
      http()
        .post(path)
        .set(bearer(s.owner))
        .send(body)
        .expect(201)
        .then((r) => r.body.id as string);
    station = await post('/api/stations', { name: 'Cocina' });
    const cat = await post('/api/categories', { name: 'Platos' });
    dishId = await post('/api/dishes', {
      name: 'Pollo frito',
      stationId: station,
      categoryId: cat,
      priceCents: 600,
      optionGroups: groups,
    });
    pollo = await ingredient('Pollo', 'G', 450);
    papa = await ingredient('Papa', 'G', 100);
    huevo = await ingredient('Huevo', 'UNIDAD', 15);
    for (const [i, q] of [
      [pollo, 5000],
      [papa, 5000],
      [huevo, 30],
    ] as const) {
      await http()
        .post(`/api/kitchen/ingredients/${i.id}/adjust`)
        .set(bearer(s.owner))
        .send({ stock: q })
        .expect(200);
    }
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('cada opción tiene su receta y su costo; una opción que no existe da 404', async () => {
    const put = (optionId: string, items: object[]) =>
      http()
        .put(`/api/kitchen/dishes/${dishId}/options/${optionId}/recipe`)
        .set(bearer(s.owner))
        .send({ items });
    await put('no-existe', [{ ingredientId: huevo.id, quantity: 1 }]).expect(404);
    await http()
      .put(`/api/kitchen/dishes/${dishId}/recipe`)
      .set(bearer(s.owner))
      .send({ items: [{ ingredientId: pollo.id, quantity: 200 }] })
      .expect(200);
    await put(id.papas, [{ ingredientId: papa.id, quantity: 150 }]).expect(200);
    const d = (await put(id.huevo, [{ ingredientId: huevo.id, quantity: 1 }]).expect(200))
      .body as DishCostDto;
    expect(d.costCents).toBe(90); // solo la base: 200 g × 0,45
    expect(d.options.map((o) => [o.name, o.costCents])).toEqual([
      ['Arroz', null],
      ['Papas fritas', 15],
      ['Huevo frito', 15],
    ]);
    expect(d.options[2]!.netPriceCents).toBe(100); // 1,15 con IVA 15 %
    // El ingrediente cuenta como usado y no se puede borrar.
    await http().delete(`/api/kitchen/ingredients/${huevo.id}`).set(bearer(s.owner)).expect(409);
  });

  it('al pedir se descuentan la base y las opciones elegidas', async () => {
    await http()
      .put('/api/kitchen/settings')
      .set(bearer(s.owner))
      .send({ stockEnabled: true })
      .expect(200);
    await order([id.papas, id.huevo], 2);
    expect(await stock(pollo)).toBe(4600);
    expect(await stock(papa)).toBe(4700);
    expect(await stock(huevo)).toBe(28);
    // Con arroz (sin receta) y sin extras: solo la base.
    await order([id.arroz]);
    expect(await stock(pollo)).toBe(4400);
    expect(await stock(papa)).toBe(4700);
    expect(await stock(huevo)).toBe(28);
  });
});

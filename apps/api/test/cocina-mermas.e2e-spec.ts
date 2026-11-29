import { type INestApplication } from '@nestjs/common';
import {
  type IngredientDto,
  type IngredientMovementDto,
  type KitchenCountDto,
  type KitchenLossesDto,
  type ShoppingListDto,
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

describe('Inventario de cocina: mermas, conteo y lista de compras (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let s: Sessions;
  let pollo: IngredientDto;
  let arroz: IngredientDto;
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  const stockOf = async (id: string) =>
    (await prisma.ingredient.findUniqueOrThrow({ where: { id } })).stock;

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'mermaA');
    s = await sessionsFor(app, a);
    const create = async (name: string, cost: number) =>
      (
        await http()
          .post('/api/kitchen/ingredients')
          .set(bearer(s.owner))
          .send({ name, unit: 'G', costPerBigUnitCents: cost })
          .expect(201)
      ).body as IngredientDto;
    pollo = await create('Pollo', 450);
    arroz = await create('Arroz', 120);
    const buy = (ingredientId: string, quantity: number, totalCents: number, supplier?: string) =>
      http()
        .post('/api/kitchen/purchases')
        .set(bearer(s.owner))
        .send({ ingredientId, quantity, totalCents, supplier })
        .expect(201);
    await buy(pollo.id, 2000, 900, 'Pronaca');
    await buy(arroz.id, 5000, 600);
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('merma: sale del inventario con su motivo y su valor', async () => {
    const url = `/api/kitchen/ingredients/${pollo.id}/waste`;
    await http()
      .post(url)
      .set(bearer(s.cashier))
      .send({ quantity: 1, reason: 'Se dañó' })
      .expect(403);
    await http().post(url).set(bearer(s.owner)).send({ quantity: 200, reason: 'x' }).expect(400);
    const ing = (
      await http()
        .post(url)
        .set(bearer(s.owner))
        .send({ quantity: 200, reason: 'Se dañó' })
        .expect(200)
    ).body as IngredientDto;
    expect(ing.stock).toBe(1800);
    const last = (
      (await http().get(`/api/kitchen/ingredients/${pollo.id}/movements`).set(bearer(s.owner)))
        .body as IngredientMovementDto[]
    )[0]!;
    expect(last).toMatchObject({ type: 'MERMA', quantity: -200, note: 'Se dañó' });
  });

  it('conteo de varios ingredientes: deja lo contado y valora la diferencia', async () => {
    const post = (body: object) =>
      http().post('/api/kitchen/counts').set(bearer(s.owner)).send(body);
    await post({ lines: [] }).expect(400);
    await post({
      lines: [
        { ingredientId: pollo.id, counted: 1 },
        { ingredientId: pollo.id, counted: 2 },
      ],
    }).expect(400);
    const c = (
      await post({
        note: 'Cierre del sábado',
        lines: [
          { ingredientId: pollo.id, counted: 1700 },
          { ingredientId: arroz.id, counted: 5000 },
        ],
      }).expect(201)
    ).body as KitchenCountDto;
    expect(c.totalDiffCents).toBe(-45); // faltaron 100 g de pollo × 0,45 ¢
    expect(c.lines.map((l) => [l.name, l.expected, l.counted, l.diff])).toEqual([
      ['Pollo', 1800, 1700, -100],
      ['Arroz', 5000, 5000, 0],
    ]);
    expect(await stockOf(pollo.id)).toBe(1700);
    const list = (await http().get('/api/kitchen/counts').set(bearer(s.owner)).expect(200))
      .body as KitchenCountDto[];
    expect(list[0]).toMatchObject({ id: c.id, note: 'Cierre del sábado' });
  });

  it('pérdidas del mes y lista de compras por proveedor', async () => {
    const l = (await http().get('/api/kitchen/losses').set(bearer(s.owner)).expect(200))
      .body as KitchenLossesDto;
    expect(l).toEqual({
      wasteCents: 90,
      countDiffCents: -45,
      topWaste: [{ name: 'Pollo', valueCents: 90 }],
    });

    for (const [id, minStock] of [
      [pollo.id, 2000],
      [arroz.id, 6000],
    ] as const) {
      await http()
        .patch(`/api/kitchen/ingredients/${id}`)
        .set(bearer(s.owner))
        .send({ minStock })
        .expect(200);
    }
    const sl = (await http().get('/api/kitchen/shopping-list').set(bearer(s.owner)).expect(200))
      .body as ShoppingListDto;
    expect(sl.groups.map((g) => g.supplier)).toEqual(['Pronaca', null]);
    expect(sl.groups[0]!.items[0]).toMatchObject({
      name: 'Pollo',
      suggested: 2300,
      estCents: 1035,
    });
    expect(sl.groups[1]!.items[0]).toMatchObject({ name: 'Arroz', suggested: 7000, estCents: 840 });
    expect(sl.totalCents).toBe(1875);
  });
});

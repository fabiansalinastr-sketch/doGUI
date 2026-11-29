import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { type DishCostDto, type IngredientDto, type IngredientPurchasesDto } from '@dogui/shared';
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

describe('Inventario de cocina: ingredientes, recetas y costo por plato (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let b: TestRestaurant;
  let sa: Sessions;
  let sb: Sessions;
  let seco = '';
  let pollo: IngredientDto;
  let arroz: IngredientDto;
  let aguacate: IngredientDto;
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  const ingredient = (s: Sessions, body: object) =>
    http().post('/api/kitchen/ingredients').set(bearer(s.owner)).send(body);
  const dishes = async () =>
    (await http().get('/api/kitchen/dishes').set(bearer(sa.owner)).expect(200))
      .body as DishCostDto[];

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'cocinaA');
    b = await createTestRestaurant(prisma, 'cocinaB');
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
    seco = await post('/api/dishes', {
      name: 'Seco de pollo',
      stationId: st,
      categoryId: cat,
      priceCents: 850,
    });
    const table = await post('/api/tables', { name: 'Mesa 1', capacity: 4 });
    await http()
      .post('/api/orders')
      .set(bearer(sa.waiter))
      .send({
        clientId: randomUUID(),
        roundClientId: randomUUID(),
        tableId: table,
        items: [{ clientId: randomUUID(), dishId: seco, quantity: 3 }],
      })
      .expect(201);
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id, b.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('ingredientes: solo el dueño, sin nombres repetidos', async () => {
    await http().get('/api/kitchen/ingredients').set(bearer(sa.cashier)).expect(403);
    await http().get('/api/kitchen/dishes').set(bearer(sa.waiter)).expect(403);
    pollo = (
      await ingredient(sa, { name: 'Pollo', unit: 'G', costPerBigUnitCents: 450 }).expect(201)
    ).body as IngredientDto;
    expect(pollo.unitCost).toBeCloseTo(0.45);
    arroz = (
      await ingredient(sa, { name: 'Arroz', unit: 'G', costPerBigUnitCents: 120 }).expect(201)
    ).body as IngredientDto;
    aguacate = (
      await ingredient(sa, { name: 'Aguacate', unit: 'UNIDAD', costPerBigUnitCents: 50 }).expect(
        201,
      )
    ).body as IngredientDto;
    await ingredient(sa, { name: ' pollo ', unit: 'G' }).expect(409);
    await ingredient(sa, { name: 'Sal', unit: 'TAZA' }).expect(400);
    // Otro negocio puede tener su propio «Pollo».
    await ingredient(sb, { name: 'Pollo', unit: 'G' }).expect(201);
  });

  it('receta y costo: % de costo sobre el precio sin IVA y porciones vendidas', async () => {
    let d = (await dishes()).find((x) => x.dishId === seco)!;
    expect(d).toMatchObject({ costCents: null, foodCostPct: null, soldLast30: 3 });

    const put = (items: object[]) =>
      http().put(`/api/kitchen/dishes/${seco}/recipe`).set(bearer(sa.owner)).send({ items });
    await put([{ ingredientId: pollo.id, quantity: 0 }]).expect(400);
    await put([
      { ingredientId: pollo.id, quantity: 250 },
      { ingredientId: pollo.id, quantity: 10 },
    ]).expect(400);
    // Un ingrediente de otro negocio no sirve.
    const ajeno = (
      (await http().get('/api/kitchen/ingredients').set(bearer(sb.owner))).body as IngredientDto[]
    )[0]!;
    await put([{ ingredientId: ajeno.id, quantity: 10 }]).expect(400);

    d = (
      await put([
        { ingredientId: pollo.id, quantity: 250 },
        { ingredientId: arroz.id, quantity: 150 },
        { ingredientId: aguacate.id, quantity: 0.5 },
      ]).expect(200)
    ).body as DishCostDto;
    // 250 g × 0,45 + 150 g × 0,12 + 0,5 × 50 = 112,5 + 18 + 25 = 155,5 ¢
    expect(d.costCents).toBeCloseTo(155.5);
    expect(d.netPriceCents).toBeCloseTo(739.13);
    expect(d.foodCostPct).toBe(21);
    expect(d.marginCents).toBeCloseTo(583.63);
    expect(d.recipe.map((r) => r.name)).toEqual(['Pollo', 'Aguacate', 'Arroz']);
  });

  it('compras: actualizan el costo; un ingrediente en uso no se borra', async () => {
    await http().delete(`/api/kitchen/ingredients/${pollo.id}`).set(bearer(sa.owner)).expect(409);
    const p = (
      await http()
        .post('/api/kitchen/purchases')
        .set(bearer(sa.owner))
        .send({ ingredientId: pollo.id, quantity: 5000, totalCents: 2500, supplier: 'Pronaca' })
        .expect(201)
    ).body as IngredientPurchasesDto;
    expect(p.monthTotalCents).toBe(2500);
    expect(p.purchases[0]).toMatchObject({ ingredientName: 'Pollo', supplier: 'Pronaca' });
    const d = (await dishes()).find((x) => x.dishId === seco)!;
    expect(d.costCents).toBeCloseTo(168); // 250 × 0,5 + 18 + 25

    // Sin receta y con compras: se archiva; sin nada: se borra.
    await http()
      .put(`/api/kitchen/dishes/${seco}/recipe`)
      .set(bearer(sa.owner))
      .send({ items: [{ ingredientId: arroz.id, quantity: 150 }] })
      .expect(200);
    expect(
      (
        await http()
          .delete(`/api/kitchen/ingredients/${pollo.id}`)
          .set(bearer(sa.owner))
          .expect(200)
      ).body,
    ).toEqual({ result: 'ARCHIVADO' });
    expect(
      (
        await http()
          .delete(`/api/kitchen/ingredients/${aguacate.id}`)
          .set(bearer(sa.owner))
          .expect(200)
      ).body,
    ).toEqual({ result: 'BORRADO' });
    const left = (await http().get('/api/kitchen/ingredients').set(bearer(sa.owner)))
      .body as IngredientDto[];
    expect(left.map((i) => [i.name, i.usedIn])).toEqual([['Arroz', 1]]);
  });
});

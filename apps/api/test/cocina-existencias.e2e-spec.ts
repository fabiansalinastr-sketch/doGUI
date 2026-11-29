import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  type IngredientDto,
  type IngredientMovementDto,
  type KitchenSettingsDto,
  type OrderDto,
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

describe('Inventario de cocina: existencias y descuento al pedir (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let s: Sessions;
  let seco = '';
  let pollo: IngredientDto;
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  const stock = async () =>
    (await prisma.ingredient.findUniqueOrThrow({ where: { id: pollo.id } })).stock;
  let tables = 0;
  const order = async (quantity: number) => {
    const tableId = (
      await http()
        .post('/api/tables')
        .set(bearer(s.owner))
        .send({ name: `Mesa ${++tables}`, capacity: 4 })
        .expect(201)
    ).body.id as string;
    return (
      await http()
        .post('/api/orders')
        .set(bearer(s.waiter))
        .send({
          clientId: randomUUID(),
          roundClientId: randomUUID(),
          tableId,
          items: [{ clientId: randomUUID(), dishId: seco, quantity }],
        })
        .expect(201)
    ).body as OrderDto;
  };
  const itemOf = async (o: OrderDto) =>
    (await prisma.orderItem.findFirstOrThrow({ where: { orderId: o.id, parentItemId: null } })).id;

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'existA');
    s = await sessionsFor(app, a);
    const post = (path: string, body: object) =>
      http()
        .post(path)
        .set(bearer(s.owner))
        .send(body)
        .expect(201)
        .then((r) => r.body as { id: string });
    const st = (await post('/api/stations', { name: 'Cocina' })).id;
    const cat = (await post('/api/categories', { name: 'Platos' })).id;
    seco = (
      await post('/api/dishes', { name: 'Seco', stationId: st, categoryId: cat, priceCents: 850 })
    ).id;
    pollo = (await post('/api/kitchen/ingredients', {
      name: 'Pollo',
      unit: 'G',
      costPerBigUnitCents: 450,
    })) as unknown as IngredientDto;
    await http()
      .put(`/api/kitchen/dishes/${seco}/recipe`)
      .set(bearer(s.owner))
      .send({ items: [{ ingredientId: pollo.id, quantity: 250 }] })
      .expect(200);
    await http()
      .post('/api/kitchen/purchases')
      .set(bearer(s.owner))
      .send({ ingredientId: pollo.id, quantity: 1000, totalCents: 500 })
      .expect(201);
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('la compra suma existencia; apagado no descuenta nada', async () => {
    expect(await stock()).toBe(1000);
    await http().get('/api/kitchen/settings').set(bearer(s.waiter)).expect(403);
    const st = (await http().get('/api/kitchen/settings').set(bearer(s.owner)).expect(200))
      .body as KitchenSettingsDto;
    expect(st).toEqual({ stockEnabled: false, lowCount: 0 });
    await order(1);
    expect(await stock()).toBe(1000);
  });

  it('activado: pedir descuenta la receta; cancelar antes de preparar la devuelve', async () => {
    await http()
      .put('/api/kitchen/settings')
      .set(bearer(s.owner))
      .send({ stockEnabled: true })
      .expect(200);
    const o = await order(2);
    expect(await stock()).toBe(500);
    const id = await itemOf(o);
    await http().post(`/api/order-items/${id}/cancel`).set(bearer(s.owner)).send({}).expect(200);
    expect(await stock()).toBe(1000);

    // Ya en preparación: el pollo se usó, no vuelve.
    const o2 = await order(1);
    const id2 = await itemOf(o2);
    await prisma.orderItem.update({ where: { id: id2 }, data: { status: 'EN_PREPARACION' } });
    await http()
      .post(`/api/order-items/${id2}/cancel`)
      .set(bearer(s.owner))
      .send({ reason: 'Se quemó' })
      .expect(200);
    expect(await stock()).toBe(750);

    const moves = (
      await http()
        .get(`/api/kitchen/ingredients/${pollo.id}/movements`)
        .set(bearer(s.owner))
        .expect(200)
    ).body as IngredientMovementDto[];
    expect(moves.map((m) => [m.type, m.quantity])).toEqual([
      ['VENTA', -250],
      ['DEVOLUCION', 500],
      ['VENTA', -500],
      ['COMPRA', 1000],
    ]);
    expect(moves[0]!.dishName).toBe('Seco');
  });

  it('mínimo y aviso de faltante; el conteo ajusta la existencia', async () => {
    let ing = (
      await http()
        .patch(`/api/kitchen/ingredients/${pollo.id}`)
        .set(bearer(s.owner))
        .send({ minStock: 800 })
        .expect(200)
    ).body as IngredientDto;
    expect(ing).toMatchObject({ stock: 750, minStock: 800, low: true });
    expect(
      ((await http().get('/api/kitchen/settings').set(bearer(s.owner))).body as KitchenSettingsDto)
        .lowCount,
    ).toBe(1);

    ing = (
      await http()
        .post(`/api/kitchen/ingredients/${pollo.id}/adjust`)
        .set(bearer(s.owner))
        .send({ stock: 2000, note: 'Conteo del lunes' })
        .expect(200)
    ).body as IngredientDto;
    expect(ing).toMatchObject({ stock: 2000, low: false });
    const last = (
      (await http().get(`/api/kitchen/ingredients/${pollo.id}/movements`).set(bearer(s.owner)))
        .body as IngredientMovementDto[]
    )[0]!;
    expect(last).toMatchObject({ type: 'AJUSTE', quantity: 1250, note: 'Conteo del lunes' });

    // Quitar el aviso.
    ing = (
      await http()
        .patch(`/api/kitchen/ingredients/${pollo.id}`)
        .set(bearer(s.owner))
        .send({ minStock: null })
        .expect(200)
    ).body as IngredientDto;
    expect(ing.minStock).toBeNull();
  });
});

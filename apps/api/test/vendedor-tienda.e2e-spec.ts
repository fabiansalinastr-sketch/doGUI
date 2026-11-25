import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  type ProductDto,
  type SaleDto,
  type SaleTicketDto,
  type SellerSalesDto,
  type UserDto,
} from '@dogui/shared';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import {
  bootApp,
  createTestRestaurant,
  deleteRestaurants,
  linkDevice,
  loginPin,
  sessionsFor,
  type TestRestaurant,
} from './helpers';

type Sessions = Awaited<ReturnType<typeof sessionsFor>>;
const CF = { idType: 'CONSUMIDOR_FINAL' };

describe('Tienda: vendedores, tickets y ventas por vendedor (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let sa: Sessions;
  let gorra: ProductDto;
  let seller: UserDto;
  let sellerToken = '';
  let ticket: SaleTicketDto;
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  const variant = () => gorra.variants[0]!.id;
  const sell = (body: object) =>
    http()
      .post('/api/sales')
      .set(bearer(sa.cashier))
      .send({
        clientId: randomUUID(),
        items: [{ variantId: variant(), quantity: 1 }],
        customer: CF,
        payments: [{ method: 'EFECTIVO', amountCents: 1000 }],
        ...body,
      });

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'vendA');
    await prisma.restaurant.update({ where: { id: a.id }, data: { businessType: 'TIENDA' } });
    sa = await sessionsFor(app, a);
    gorra = (
      await http()
        .post('/api/products')
        .set(bearer(sa.owner))
        .send({ name: 'Gorra', priceCents: 1000, sizes: [], colors: [] })
        .expect(201)
    ).body as ProductDto;
    await http()
      .post('/api/stock/entries')
      .set(bearer(sa.owner))
      .send({ lines: [{ variantId: variant(), quantity: 10, unitCostCents: 400 }] })
      .expect(200);
    seller = (
      await http()
        .post('/api/users')
        .set(bearer(sa.owner))
        .send({ name: 'Sofía Vera', role: 'VENDEDOR', pin: '4826' })
        .expect(201)
    ).body as UserDto;
    const { deviceToken } = await linkDevice(app, sa.owner, 'Celular Sofía');
    sellerToken = (
      (await loginPin(app, deviceToken, '4826').expect(200)).body as {
        accessToken: string;
      }
    ).accessToken;
    await http()
      .post('/api/cash-sessions/open')
      .set(bearer(sa.cashier))
      .send({ openingCents: 0 })
      .expect(201);
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('el vendedor ve productos y arma tickets, pero no cobra', async () => {
    await http().get('/api/products').set(bearer(sellerToken)).expect(200);
    await http()
      .post('/api/sales')
      .set(bearer(sellerToken))
      .send({ clientId: randomUUID(), items: [], customer: CF, payments: [] })
      .expect(403);
    await http().get('/api/store-orders').set(bearer(sellerToken)).expect(403);
    await http()
      .post('/api/sale-tickets')
      .set(bearer(sellerToken))
      .send({ clientId: randomUUID(), items: [{ variantId: variant(), quantity: 50 }] })
      .expect(409);
    ticket = (
      await http()
        .post('/api/sale-tickets')
        .set(bearer(sellerToken))
        .send({
          clientId: randomUUID(),
          items: [{ variantId: variant(), quantity: 2 }],
          customerName: 'Ana',
        })
        .expect(200)
    ).body as SaleTicketDto;
    expect(ticket).toMatchObject({
      number: 1,
      status: 'ABIERTO',
      sellerName: 'Sofía Vera',
      totalCents: 2000,
      items: [{ productName: 'Gorra', quantity: 2 }],
    });
    const mine = (await http().get('/api/sale-tickets').set(bearer(sellerToken)).expect(200))
      .body as SaleTicketDto[];
    expect(mine.map((t) => t.id)).toEqual([ticket.id]);
  });

  it('la caja cobra el ticket y la venta queda a nombre del vendedor', async () => {
    const open = (await http().get('/api/sale-tickets').set(bearer(sa.cashier)).expect(200))
      .body as SaleTicketDto[];
    expect(open.map((t) => t.number)).toEqual([1]);
    const sale = (
      (
        await sell({
          ticketId: ticket.id,
          items: [{ variantId: variant(), quantity: 2 }],
          payments: [{ method: 'EFECTIVO', amountCents: 2000 }],
        }).expect(200)
      ).body as { sale: SaleDto }
    ).sale;
    expect(sale.sellerName).toBe('Sofía Vera');
    expect((await http().get('/api/sale-tickets').set(bearer(sa.cashier))).body).toEqual([]);
    await sell({ ticketId: ticket.id }).expect(409);

    // Venta directa en caja indicando el vendedor, y otra sin vendedor.
    const direct = ((await sell({ sellerId: seller.id }).expect(200)).body as { sale: SaleDto })
      .sale;
    expect(direct.sellerName).toBe('Sofía Vera');
    await sell({ sellerId: a.waiter.id }).expect(400);
    await sell({}).expect(200);
  });

  it('el vendedor anula sus tickets; el dueño ve las ventas por vendedor', async () => {
    const t2 = (
      await http()
        .post('/api/sale-tickets')
        .set(bearer(sellerToken))
        .send({ clientId: randomUUID(), items: [{ variantId: variant(), quantity: 1 }] })
        .expect(200)
    ).body as SaleTicketDto;
    await http().post(`/api/sale-tickets/${t2.id}/cancel`).set(bearer(sellerToken)).expect(200);
    await http().post(`/api/sale-tickets/${t2.id}/cancel`).set(bearer(sellerToken)).expect(409);

    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(
      new Date(),
    );
    await http()
      .get(`/api/reports/sellers?from=${today}&to=${today}`)
      .set(bearer(sa.cashier))
      .expect(403);
    const rep = (
      await http()
        .get(`/api/reports/sellers?from=${today}&to=${today}`)
        .set(bearer(sa.owner))
        .expect(200)
    ).body as SellerSalesDto;
    expect(rep.rows).toEqual([
      { sellerId: seller.id, name: 'Sofía Vera', sales: 2, units: 3, totalCents: 3000 },
      { sellerId: null, name: 'Caja (sin vendedor)', sales: 1, units: 1, totalCents: 1000 },
    ]);
    // Con ventas, el vendedor no se borra del todo (queda oculto con su historial).
    const del = await http().delete(`/api/users/${seller.id}`).set(bearer(sa.owner)).expect(200);
    expect((del.body as { result: string }).result).toBe('OCULTO');
  });
});

import { randomUUID } from 'node:crypto';
import { type AddressInfo } from 'node:net';
import { type INestApplication } from '@nestjs/common';
import {
  type BillingOverviewDto,
  type CashSessionDto,
  type KdsTicketDto,
  type KdsTicketPayload,
  type LoginResponse,
  type MenuResponse,
  type OrderDto,
  type PayBillResponse,
  SocketCommands,
  SocketEvents,
  type TableOverviewDto,
  type WaiterItemReadyPayload,
} from '@dogui/shared';
import { PrismaClient } from '@prisma/client';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import { bootApp, createTestRestaurant, deleteRestaurants, type TestRestaurant } from './helpers';

/**
 * Flujo completo de un día de trabajo, tal como lo vive el restaurante:
 * login → abrir mesa → pedido con platos de 2 estaciones → cocina marca "listo" →
 * el mesero recibe el aviso → cobro mixto → cierre de caja cuadrado.
 */
describe('Flujo completo de un pedido (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let baseUrl: string;
  let r: TestRestaurant;
  const sockets: Socket[] = [];
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  const wait = (ms: number) => new Promise((res) => setTimeout(res, ms));

  function waitFor<T>(s: Socket, event: string, timeoutMs = 3000): Promise<T> {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`No llegó el evento ${event}`)), timeoutMs);
      s.once(event, (p: T) => {
        clearTimeout(t);
        resolve(p);
      });
    });
  }

  async function socketFor(token: string): Promise<Socket> {
    const s = io(baseUrl, { auth: { token }, transports: ['websocket'], forceNew: true });
    sockets.push(s);
    await new Promise<void>((res, rej) => {
      s.on('connect', () => res());
      s.on('connect_error', rej);
    });
    return s;
  }

  beforeAll(async () => {
    app = await bootApp();
    await app.listen(0);
    baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
    r = await createTestRestaurant(prisma, 'flujo');
  });

  afterAll(async () => {
    sockets.forEach((s) => s.disconnect());
    await deleteRestaurants(prisma, [r.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('de la mesa al cierre de caja', async () => {
    // ── 1. El dueño entra, prepara el menú y vincula los dispositivos ──
    const owner = (
      await http()
        .post('/api/auth/login')
        .send({ email: r.owner.email, password: r.owner.password })
        .expect(200)
    ).body as LoginResponse;
    const asOwner = bearer(owner.accessToken);
    const id = (res: request.Response) => (res.body as { id: string }).id;
    const cocina = id(
      await http().post('/api/stations').set(asOwner).send({ name: 'Cocina' }).expect(201),
    );
    const parrilla = id(
      await http().post('/api/stations').set(asOwner).send({ name: 'Parrilla' }).expect(201),
    );
    const cat = id(
      await http().post('/api/categories').set(asOwner).send({ name: 'Platos' }).expect(201),
    );
    await http()
      .post('/api/dishes')
      .set(asOwner)
      .send({ name: 'Encebollado', priceCents: 550, stationId: cocina, categoryId: cat })
      .expect(201);
    await http()
      .post('/api/dishes')
      .set(asOwner)
      .send({ name: 'Churrasco', priceCents: 950, stationId: parrilla, categoryId: cat })
      .expect(201);
    const mesa = id(
      await http()
        .post('/api/tables')
        .set(asOwner)
        .send({ name: 'Mesa 7', capacity: 4 })
        .expect(201),
    );
    const { deviceToken } = (
      await http().post('/api/auth/devices').set(asOwner).send({ name: 'Tablet' }).expect(201)
    ).body as {
      deviceToken: string;
    };

    // ── 2. Login por PIN de cada rol ──
    const pin = async (p: string) =>
      (
        (await http().post('/api/auth/pin').send({ deviceToken, pin: p }).expect(200))
          .body as LoginResponse
      ).accessToken;
    const waiterToken = await pin(r.waiter.pin);
    const cookToken = await pin(r.cook.pin);
    const cashierToken = await pin(r.cashier.pin);

    // Sockets: cada estación en su pantalla y el mesero.
    const waiterSocket = await socketFor(waiterToken);
    const ownerPanel = await socketFor(owner.accessToken);
    const cocinaScreen = await socketFor(cookToken);
    const parrillaScreen = await socketFor(cookToken);
    expect(
      await cocinaScreen.emitWithAck(SocketCommands.STATION_JOIN, { stationId: cocina }),
    ).toEqual({ ok: true });
    expect(
      await parrillaScreen.emitWithAck(SocketCommands.STATION_JOIN, { stationId: parrilla }),
    ).toEqual({ ok: true });

    // ── 3. El cajero abre la caja ──
    await http()
      .post('/api/cash-sessions/open')
      .set(bearer(cashierToken))
      .send({ openingCents: 2000 })
      .expect(201);

    // ── 4. El mesero abre la mesa con platos de 2 estaciones ──
    const menu = (await http().get('/api/menu').set(bearer(waiterToken)).expect(200))
      .body as MenuResponse;
    const dishes = new Map(menu.categories.flatMap((c) => c.dishes).map((d) => [d.name, d.id]));
    const ticketCocina = waitFor<KdsTicketPayload>(cocinaScreen, SocketEvents.KDS_TICKET_NEW);
    const ticketParrilla = waitFor<KdsTicketPayload>(parrillaScreen, SocketEvents.KDS_TICKET_NEW);
    const order = (
      await http()
        .post('/api/orders')
        .set(bearer(waiterToken))
        .send({
          clientId: randomUUID(),
          roundClientId: randomUUID(),
          tableId: mesa,
          guests: 2,
          items: [
            {
              clientId: randomUUID(),
              dishId: dishes.get('Encebollado'),
              quantity: 2,
              notes: 'Sin cebolla',
            },
            { clientId: randomUUID(), dishId: dishes.get('Churrasco'), quantity: 1 },
          ],
        })
        .expect(201)
    ).body as OrderDto;

    // El pedido se dividió: cada estación recibió solo lo suyo.
    expect((await ticketCocina).items.map((i) => `${i.quantity}× ${i.dishName}`)).toEqual([
      '2× Encebollado',
    ]);
    expect((await ticketParrilla).items.map((i) => `${i.quantity}× ${i.dishName}`)).toEqual([
      '1× Churrasco',
    ]);

    // ── 5. Cocina prepara y marca "listo"; el mesero recibe el aviso ──
    for (const stationId of [cocina, parrilla]) {
      const [card] = (
        await http()
          .get(`/api/kds/stations/${stationId}/tickets`)
          .set(bearer(cookToken))
          .expect(200)
      ).body as KdsTicketDto[];
      const itemIds = card!.items.map((i) => i.id);
      await http()
        .post('/api/kds/items/status')
        .set(bearer(cookToken))
        .send({ itemIds, status: 'EN_PREPARACION' })
        .expect(200);
      const aviso = waitFor<WaiterItemReadyPayload>(waiterSocket, SocketEvents.WAITER_ITEM_READY);
      await http()
        .post('/api/kds/items/status')
        .set(bearer(cookToken))
        .send({ itemIds, status: 'LISTO' })
        .expect(200);
      const payload = await aviso;
      expect(payload).toMatchObject({ orderId: order.id, tableName: 'Mesa 7' });
      expect(payload.items.map((i) => i.id)).toEqual(itemIds);
    }

    // ── 6. El mesero entrega y pide la cuenta ──
    await http()
      .post('/api/order-items/deliver')
      .set(bearer(waiterToken))
      .send({ itemIds: order.items.map((i) => i.id) })
      .expect(200);
    await http().post(`/api/orders/${order.id}/request-bill`).set(bearer(waiterToken)).expect(200);
    let tables = (await http().get('/api/tables/overview').set(bearer(cashierToken)))
      .body as TableOverviewDto[];
    expect(tables[0]!.status).toBe('POR_COBRAR');

    // ── 7. Caja cobra con pago mixto ──
    // 2 × 5,50 + 9,50 = 20,50 → base 17,83 + IVA 2,67 + servicio 1,78 = 22,28
    const billing = (
      await http()
        .post(`/api/orders/${order.id}/bills`)
        .set(bearer(cashierToken))
        .send({ mode: 'NINGUNA' })
        .expect(200)
    ).body as BillingOverviewDto;
    const bill = billing.bills[0]!;
    expect(bill.totalCents).toBe(2228);
    // El panel del dueño se entera del cobro en vivo.
    const panelAviso = waitFor<{ totalCents: number }>(ownerPanel, SocketEvents.BILL_PAID);
    const paid = (
      await http()
        .post(`/api/bills/${bill.id}/pay`)
        .set(bearer(cashierToken))
        .send({
          customer: { idType: 'CONSUMIDOR_FINAL' },
          payments: [
            { method: 'EFECTIVO', amountCents: 1228, receivedCents: 2000 },
            { method: 'TARJETA', amountCents: 1000, reference: 'VOUCHER-777' },
          ],
        })
        .expect(200)
    ).body as PayBillResponse;
    expect(paid).toMatchObject({ orderClosed: true, changeCents: 772 });
    expect(await panelAviso).toMatchObject({ totalCents: 2228 });
    const live = (await http().get('/api/reports/live').set(asOwner).expect(200)).body as {
      salesCents: number;
      orders: number;
    };
    expect(live).toMatchObject({ salesCents: 2228, orders: 1 });
    tables = (await http().get('/api/tables/overview').set(bearer(cashierToken)))
      .body as TableOverviewDto[];
    expect(tables[0]!.status).toBe('LIBRE');

    // ── 8. Cierre de caja cuadrado ──
    const current = (
      await http().get('/api/cash-sessions/current').set(bearer(cashierToken)).expect(200)
    ).body as CashSessionDto;
    expect(current).toMatchObject({
      totalsByMethod: { EFECTIVO: 1228, TARJETA: 1000, TRANSFERENCIA: 0 },
      expectedCashCents: 3228, // 20,00 iniciales + 12,28 cobrados en efectivo
    });
    const closed = (
      await http()
        .post(`/api/cash-sessions/${current.id}/close`)
        .set(bearer(cashierToken))
        .send({ countedCashCents: 3228 })
        .expect(200)
    ).body as CashSessionDto;
    expect(closed).toMatchObject({ status: 'CERRADA', differenceCents: 0 });

    // ── 9. Todo quedó registrado para el análisis ──
    await wait(50);
    const events = await prisma.domainEvent.findMany({
      where: { restaurantId: r.id },
      orderBy: { createdAt: 'asc' },
    });
    const types = events.map((e) => e.type);
    for (const t of [
      'caja.abierta',
      'pedido.creado',
      'item.en_preparacion',
      'item.listo',
      'item.entregado',
      'pedido.cuenta_solicitada',
      'caja.pago_registrado',
      'caja.comprobante_emitido',
      'caja.cerrada',
    ]) {
      expect(types).toContain(t);
    }
  });
});

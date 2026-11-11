import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  type BillingOverviewDto,
  type InvoiceDto,
  type MediaUploadResponse,
  type OrderDto,
  type PayBillResponse,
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

/** Una imagen JPEG mínima (basta con la firma para el detector de tipo). */
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);

describe('Caja: «a nombre de» y comprobante de transferencia (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let b: TestRestaurant;
  let sa: Sessions;
  let sb: Sessions;
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  let billId = '';
  let proofId = '';

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'cajafotoA');
    b = await createTestRestaurant(prisma, 'cajafotoB');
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
    const cat = await post('/api/categories', { name: 'Todo' });
    const dish = await post('/api/dishes', {
      name: 'Seco',
      stationId: st,
      categoryId: cat,
      priceCents: 1000,
    });
    const table = await post('/api/tables', { name: 'Mesa 1', capacity: 4 });
    const order = (
      await http()
        .post('/api/orders')
        .set(bearer(sa.waiter))
        .send({
          clientId: randomUUID(),
          roundClientId: randomUUID(),
          tableId: table,
          items: [{ clientId: randomUUID(), dishId: dish, quantity: 1 }],
        })
        .expect(201)
    ).body as OrderDto;
    await http()
      .post('/api/cash-sessions/open')
      .set(bearer(sa.cashier))
      .send({ openingCents: 0 })
      .expect(201);
    billId = (
      (
        await http()
          .post(`/api/orders/${order.id}/bills`)
          .set(bearer(sa.cashier))
          .send({ mode: 'NINGUNA' })
          .expect(200)
      ).body as BillingOverviewDto
    ).bills[0]!.id;
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id, b.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('la foto del comprobante es privada: solo caja y dueño del mismo restaurante', async () => {
    const up = (
      await http()
        .post('/api/media/comprobantes')
        .set(bearer(sa.cashier))
        .attach('foto', JPEG, 'comprobante.jpg')
        .expect(201)
    ).body as MediaUploadResponse;
    proofId = up.id;
    expect(up.url).toBe(`/api/media/comprobantes/${proofId}`);
    // Por la ruta pública de fotos no sale.
    await http().get(`/api/media/${proofId}`).expect(404);
    await http().get(`/api/media/comprobantes/${proofId}`).expect(401);
    await http().get(`/api/media/comprobantes/${proofId}`).set(bearer(sa.waiter)).expect(403);
    await http().get(`/api/media/comprobantes/${proofId}`).set(bearer(sb.cashier)).expect(404);
    const ok = await http()
      .get(`/api/media/comprobantes/${proofId}`)
      .set(bearer(sa.owner))
      .expect(200);
    expect(ok.headers['cache-control']).toBe('private, no-store');
    // El mesero no puede subir comprobantes.
    await http()
      .post('/api/media/comprobantes')
      .set(bearer(sa.waiter))
      .attach('foto', JPEG, 'x.jpg')
      .expect(403);
  });

  it('cobra por transferencia con titular y foto; «a nombre de» va en el comprobante', async () => {
    // Una foto de otro restaurante no sirve.
    const foreign = (
      await http()
        .post('/api/media/comprobantes')
        .set(bearer(sb.cashier))
        .attach('foto', JPEG, 'c.jpg')
        .expect(201)
    ).body as MediaUploadResponse;
    const pay = (proof: string) =>
      http()
        .post(`/api/bills/${billId}/pay`)
        .set(bearer(sa.cashier))
        .send({
          customer: { idType: 'CONSUMIDOR_FINAL', name: 'Andrea' },
          payments: [
            {
              method: 'TRANSFERENCIA',
              amountCents: 1087,
              reference: '123456',
              payerName: 'Andrea Pérez',
              proofMediaId: proof,
            },
          ],
        });
    await pay(foreign.id).expect(400);
    const res = (await pay(proofId).expect(200)).body as PayBillResponse;

    const inv = (
      await http().get(`/api/invoices/${res.invoiceId}`).set(bearer(sa.cashier)).expect(200)
    ).body as InvoiceDto;
    expect(inv.customer).toMatchObject({ name: 'CONSUMIDOR FINAL', aNombreDe: 'Andrea' });
    expect(inv.payments[0]).toMatchObject({
      method: 'TRANSFERENCIA',
      payerName: 'Andrea Pérez',
      proofMediaId: proofId,
    });
    const list = await http().get('/api/invoices').set(bearer(sa.cashier)).expect(200);
    expect(list.text).toContain('Andrea (consumidor final)');
  });
});

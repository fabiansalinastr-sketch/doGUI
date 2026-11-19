import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  type BillingOverviewDto,
  type CustomerExportDto,
  type CustomerPrivacyItemDto,
  type MediaUploadResponse,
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

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
const CEDULA = '1710034065';

describe('Privacidad de clientes: buscar, exportar y borrar datos (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let b: TestRestaurant;
  let sa: Sessions;
  let sb: Sessions;
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  let customerId = '';
  let proofId = '';

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'privA');
    b = await createTestRestaurant(prisma, 'privB');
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
    const billId = (
      (
        await http()
          .post(`/api/orders/${order.id}/bills`)
          .set(bearer(sa.cashier))
          .send({ mode: 'NINGUNA' })
          .expect(200)
      ).body as BillingOverviewDto
    ).bills[0]!;
    proofId = (
      (
        await http()
          .post('/api/media/comprobantes')
          .set(bearer(sa.cashier))
          .attach('foto', JPEG, 'c.jpg')
          .expect(201)
      ).body as MediaUploadResponse
    ).id;
    await http()
      .post(`/api/bills/${billId.id}/pay`)
      .set(bearer(sa.cashier))
      .send({
        customer: {
          idType: 'CEDULA',
          idNumber: CEDULA,
          name: 'Juan Pérez',
          email: 'juan@correo.test',
        },
        payments: [
          {
            method: 'TRANSFERENCIA',
            amountCents: billId.totalCents,
            payerName: 'Juan Pérez',
            proofMediaId: proofId,
          },
        ],
      })
      .expect(200);
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id, b.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('solo el dueño del mismo restaurante busca clientes', async () => {
    await http().get('/api/customers').set(bearer(sa.cashier)).expect(403);
    const mine = (await http().get('/api/customers?q=juan').set(bearer(sa.owner)).expect(200))
      .body as CustomerPrivacyItemDto[];
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ name: 'Juan Pérez', invoicesCount: 1, anonymized: false });
    customerId = mine[0]!.id;
    const other = (await http().get('/api/customers?q=juan').set(bearer(sb.owner)).expect(200))
      .body as CustomerPrivacyItemDto[];
    expect(other).toHaveLength(0);
    await http().get(`/api/customers/${customerId}/export`).set(bearer(sb.owner)).expect(404);
  });

  it('la exportación incluye comprobantes y transferencias', async () => {
    const exp = (
      await http().get(`/api/customers/${customerId}/export`).set(bearer(sa.owner)).expect(200)
    ).body as CustomerExportDto;
    expect(exp.customer).toMatchObject({ idNumber: CEDULA, email: 'juan@correo.test' });
    expect(exp.invoices).toHaveLength(1);
    expect(exp.invoices[0]!.transfers).toEqual([
      expect.objectContaining({ payerName: 'Juan Pérez', hasProofPhoto: true }),
    ]);
  });

  it('borrar los datos quita también el titular y la foto del comprobante', async () => {
    const r = await http()
      .post(`/api/customers/${customerId}/anonymize`)
      .set(bearer(sa.owner))
      .expect(200);
    expect(r.body).toMatchObject({ customerId, invoicesCleaned: 1 });
    const exp = (
      await http().get(`/api/customers/${customerId}/export`).set(bearer(sa.owner)).expect(200)
    ).body as CustomerExportDto;
    expect(exp.customer).toMatchObject({ idNumber: null, name: null, email: null, phone: null });
    expect(exp.invoices[0]).toMatchObject({ customerEmail: null, aNombreDe: null });
    expect(exp.invoices[0]!.transfers).toEqual([
      expect.objectContaining({ payerName: null, hasProofPhoto: false }),
    ]);
    // El comprobante tributario conserva nombre y documento (obligación legal).
    expect(exp.invoices[0]).toMatchObject({ customerIdNumber: CEDULA });
    await http().get(`/api/media/comprobantes/${proofId}`).set(bearer(sa.owner)).expect(404);
  });

  it('las fotos de comprobante sin pago se borran pasado un día', async () => {
    const orphan = (
      (
        await http()
          .post('/api/media/comprobantes')
          .set(bearer(sa.cashier))
          .attach('foto', JPEG, 'o.jpg')
          .expect(201)
      ).body as MediaUploadResponse
    ).id;
    await prisma.mediaFile.update({
      where: { id: orphan },
      data: { createdAt: new Date(Date.now() - 2 * 86_400_000) },
    });
    // Al subir otra, la vieja sin uso se limpia.
    await http()
      .post('/api/media/comprobantes')
      .set(bearer(sa.cashier))
      .attach('foto', JPEG, 'n.jpg')
      .expect(201);
    expect(await prisma.mediaFile.findUnique({ where: { id: orphan } })).toBeNull();
  });
});

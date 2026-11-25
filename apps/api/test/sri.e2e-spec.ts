import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  type BillingOverviewDto,
  type ElectronicDocDto,
  type OrderDto,
  type PayBillResponse,
  type ProductDto,
  type SaleDto,
  type SriSettingsDto,
} from '@dogui/shared';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { configureApp } from '../src/app.setup';
import { AppModule } from '../src/app.module';
import { type Ambiente } from '../src/sri/comprobantes';
import { type Autorizacion, type Recepcion, SriClient } from '../src/sri/sri-client';
import { SriWorker } from '../src/sri/sri.worker';
import { type MailMessage, Mailer } from '../src/sri/mailer';
import { p12DePrueba } from '../src/sri/test-p12';
import {
  createTestRestaurant,
  deleteRestaurants,
  sessionsFor,
  type TestRestaurant,
} from './helpers';

type Sessions = Awaited<ReturnType<typeof sessionsFor>>;

/** SRI simulado: guarda lo recibido y responde según `mode`. */
class FakeMailer extends Mailer {
  sent: MailMessage[] = [];
  configured(): boolean {
    return true;
  }
  async send(m: MailMessage): Promise<void> {
    this.sent.push(m);
  }
}

class FakeSri extends SriClient {
  mode: 'OK' | 'DEVUELTA' | 'CAIDO' = 'OK';
  received: { ambiente: Ambiente; xml: string }[] = [];
  async recibir(ambiente: Ambiente, xml: string): Promise<Recepcion> {
    if (this.mode === 'CAIDO') throw new Error('timeout');
    if (this.mode === 'DEVUELTA') {
      return {
        estado: 'DEVUELTA',
        mensajes: [
          { identificador: '35', mensaje: 'ARCHIVO NO CUMPLE ESTRUCTURA XML', tipo: 'ERROR' },
        ],
      };
    }
    this.received.push({ ambiente, xml });
    return { estado: 'RECIBIDA', mensajes: [] };
  }
  async autorizar(_a: Ambiente, clave: string): Promise<Autorizacion> {
    return {
      estado: 'AUTORIZADO',
      numeroAutorizacion: clave,
      fechaAutorizacion: new Date().toISOString(),
      mensajes: [],
    };
  }
}

const FISCAL = {
  ruc: '1790012345001',
  legalName: 'PRUEBAS DOGUI S.A.',
  mainAddress: 'Av. Amazonas N1-23',
};

describe('Facturación electrónica directa con el SRI (e2e)', () => {
  const prisma = new PrismaClient();
  const fake = new FakeSri();
  const mailer = new FakeMailer();
  let app: INestApplication;
  let worker: SriWorker;
  let a: TestRestaurant;
  let t: TestRestaurant;
  let sa: Sessions;
  let st: Sessions;
  let order: OrderDto;
  const bearer = (x: string) => ({ Authorization: `Bearer ${x}` });
  const http = () => request(app.getHttpServer());
  const p12 = p12DePrueba('firma-123').toString('base64');
  const docs = async (s: Sessions) =>
    (await http().get('/api/sri/documents').set(bearer(s.owner)).expect(200))
      .body as ElectronicDocDto[];

  async function enable(s: Sessions, id: string) {
    await http()
      .put('/api/sri/certificate')
      .set(bearer(s.owner))
      .send({ p12Base64: p12, password: 'firma-123' })
      .expect(200);
    await prisma.restaurant.update({ where: { id }, data: FISCAL });
    await http()
      .put('/api/sri/environment')
      .set(bearer(s.owner))
      .send({ environment: 'PRUEBAS' })
      .expect(200);
  }

  beforeAll(async () => {
    process.env.SRI_CERT_KEY = 'clave-de-pruebas-para-cifrar-firmas-0123456789';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(SriClient)
      .useValue(fake)
      .overrideProvider(Mailer)
      .useValue(mailer)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    worker = app.get(SriWorker);
    a = await createTestRestaurant(prisma, 'sriA');
    t = await createTestRestaurant(prisma, 'sriT');
    await prisma.restaurant.update({ where: { id: t.id }, data: { businessType: 'TIENDA' } });
    sa = await sessionsFor(app, a);
    st = await sessionsFor(app, t);

    const post = (path: string, body: object) =>
      http()
        .post(path)
        .set(bearer(sa.owner))
        .send(body)
        .expect(201)
        .then((r) => r.body.id as string);
    const station = await post('/api/stations', { name: 'Cocina' });
    const cat = await post('/api/categories', { name: 'Todo' });
    const seco = await post('/api/dishes', {
      name: 'Seco de chivo',
      stationId: station,
      categoryId: cat,
      priceCents: 1000,
    });
    const agua = await post('/api/dishes', {
      name: 'Agua',
      stationId: station,
      categoryId: cat,
      priceCents: 100,
      ivaRateBp: 0,
    });
    const table = await post('/api/tables', { name: 'Mesa 1', capacity: 4 });
    order = (
      await http()
        .post('/api/orders')
        .set(bearer(sa.waiter))
        .send({
          clientId: randomUUID(),
          roundClientId: randomUUID(),
          tableId: table,
          items: [
            { clientId: randomUUID(), dishId: seco, quantity: 2 },
            { clientId: randomUUID(), dishId: agua, quantity: 1 },
          ],
        })
        .expect(201)
    ).body as OrderDto;
    for (const s of [sa, st]) {
      await http()
        .post('/api/cash-sessions/open')
        .set(bearer(s.cashier))
        .send({ openingCents: 0 })
        .expect(201);
    }
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id, t.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('configuración: solo el dueño; firma con contraseña y datos completos', async () => {
    await http().get('/api/sri/settings').set(bearer(sa.cashier)).expect(403);
    let s = (await http().get('/api/sri/settings').set(bearer(sa.owner)).expect(200))
      .body as SriSettingsDto;
    expect(s).toMatchObject({ environment: 'APAGADO', cert: null, keyConfigured: true });
    expect(s.missing).toContain('RUC (13 dígitos)');
    await http()
      .put('/api/sri/environment')
      .set(bearer(sa.owner))
      .send({ environment: 'PRUEBAS' })
      .expect(409);
    const bad = await http()
      .put('/api/sri/certificate')
      .set(bearer(sa.owner))
      .send({ p12Base64: p12, password: 'otra' })
      .expect(400);
    expect(bad.text).toContain('contraseña');
    s = (
      await http()
        .put('/api/sri/certificate')
        .set(bearer(sa.owner))
        .send({ p12Base64: p12, password: 'firma-123' })
        .expect(200)
    ).body as SriSettingsDto;
    expect(s.cert?.subject).toBe('PRUEBA DOGUI');
    // La firma queda cifrada: ni el archivo ni la contraseña se guardan tal cual.
    const row = await prisma.sriSettings.findUniqueOrThrow({ where: { restaurantId: a.id } });
    expect(Buffer.from(row.certP12!).equals(Buffer.from(p12, 'base64'))).toBe(false);
    expect(row.certPassword).not.toContain('firma-123');
    const missing = await http()
      .put('/api/sri/environment')
      .set(bearer(sa.owner))
      .send({ environment: 'PRUEBAS' })
      .expect(409);
    expect(missing.text).toContain('RUC');
    await enable(sa, a.id);
  });

  it('al cobrar se firma, se envía y queda autorizada; la nota de crédito también', async () => {
    const ov = (
      await http()
        .post(`/api/orders/${order.id}/bills`)
        .set(bearer(sa.cashier))
        .send({ mode: 'NINGUNA' })
        .expect(200)
    ).body as BillingOverviewDto;
    const bill = ov.bills[0]!;
    const paid = (
      await http()
        .post(`/api/bills/${bill.id}/pay`)
        .set(bearer(sa.cashier))
        .send({
          customer: {
            idType: 'CEDULA',
            idNumber: '1710034065',
            name: 'Ana Mora',
            email: 'ana@example.com',
          },
          payments: [{ method: 'EFECTIVO', amountCents: bill.totalCents }],
        })
        .expect(200)
    ).body as PayBillResponse;
    await worker.drain();
    let list = await docs(sa);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      kind: 'FACTURA',
      status: 'AUTORIZADO',
      environment: 'PRUEBAS',
      customerName: 'Ana Mora',
      totalCents: bill.totalCents,
    });
    expect(list[0]!.accessKey).toMatch(/^\d{49}$/);
    const sent = fake.received[0]!.xml;
    expect(sent).toContain('<ds:SignatureValue');
    expect(sent).toContain('<identificacionComprador>1710034065</identificacionComprador>');
    expect(sent).toContain('<descripcion>Seco de chivo</descripcion>');
    expect(sent).toContain('<codigoPorcentaje>0</codigoPorcentaje>');
    expect(sent).toContain(`<propina>${(bill.serviceCents / 100).toFixed(2)}</propina>`);

    const xml = await http()
      .get(`/api/sri/documents/${list[0]!.id}/xml`)
      .set(bearer(sa.owner))
      .expect(200);
    expect(xml.body.fileName).toMatch(/^factura-001-001-\d{9}\.xml$/);
    expect(xml.body.xml).toContain('<estado>AUTORIZADO</estado>');
    expect(xml.body.xml).toContain('<![CDATA[<factura id="comprobante"');

    await http()
      .post(`/api/invoices/${paid.invoiceId}/credit-note`)
      .set(bearer(sa.owner))
      .send({ reason: 'Cobro duplicado', refundMethod: 'EFECTIVO' })
      .expect(201);
    await worker.drain();
    list = await docs(sa);
    expect(list.map((d) => [d.kind, d.status])).toEqual([
      ['NOTA_CREDITO', 'AUTORIZADO'],
      ['FACTURA', 'AUTORIZADO'],
    ]);
    expect(fake.received[1]!.xml).toContain('<motivo>Cobro duplicado</motivo>');

    // El cliente dejó su correo: le llegan la factura y la nota de crédito, con el XML.
    expect(mailer.sent.map((m) => m.to)).toEqual(['ana@example.com', 'ana@example.com']);
    expect(mailer.sent[0]!.subject).toMatch(/^Factura 001-001-\d{9} · /);
    expect(mailer.sent[0]!.html).toContain('Ana Mora');
    expect(mailer.sent[0]!.html).toContain('Ambiente de pruebas');
    const [pdfAtt, xmlAtt] = mailer.sent[0]!.attachments!;
    expect(pdfAtt!.name).toMatch(/^factura-.*\.pdf$/);
    expect(pdfAtt!.content.subarray(0, 4).toString()).toBe('%PDF');
    expect(xmlAtt!.content.toString()).toContain('<estado>AUTORIZADO</estado>');
    const fact = list.find((x) => x.kind === 'FACTURA')!;
    expect(fact).toMatchObject({ emailTo: 'ana@example.com', emailError: null });
    expect(fact.emailedAt).not.toBeNull();

    // RIDE en PDF para descargar (solo el dueño del negocio).
    const pdf = (
      await http().get(`/api/sri/documents/${fact.id}/pdf`).set(bearer(sa.owner)).expect(200)
    ).body as { fileName: string; base64: string };
    expect(pdf.fileName).toMatch(/\.pdf$/);
    expect(Buffer.from(pdf.base64, 'base64').subarray(0, 4).toString()).toBe('%PDF');
    await http().get(`/api/sri/documents/${fact.id}/pdf`).set(bearer(st.owner)).expect(404);
  });

  it('tienda: venta y anulación; rechazo, SRI caído y reenvío', async () => {
    await enable(st, t.id);
    const gorra = (
      await http()
        .post('/api/products')
        .set(bearer(st.owner))
        .send({ name: 'Gorra', priceCents: 1150, sizes: [], colors: [] })
        .expect(201)
    ).body as ProductDto;
    const v = gorra.variants[0]!.id;
    await http()
      .post('/api/stock/entries')
      .set(bearer(st.owner))
      .send({ lines: [{ variantId: v, quantity: 5, unitCostCents: 400 }] })
      .expect(200);
    const sell = () =>
      http()
        .post('/api/sales')
        .set(bearer(st.cashier))
        .send({
          clientId: randomUUID(),
          items: [{ variantId: v, quantity: 1 }],
          customer: { idType: 'CONSUMIDOR_FINAL' },
          payments: [{ method: 'TARJETA', amountCents: 1150, reference: '1' }],
        })
        .expect(200)
        .then((r) => (r.body as { sale: SaleDto }).sale);

    // El SRI devuelve el comprobante: queda para corregir y reenviar.
    fake.mode = 'DEVUELTA';
    const s1 = await sell();
    await worker.drain();
    let list = await docs(st);
    expect(list[0]).toMatchObject({ status: 'DEVUELTA', number: s1.number });
    expect(list[0]!.messages[0]!.mensaje).toContain('ESTRUCTURA');
    expect(
      ((await http().get('/api/sri/settings').set(bearer(st.owner))).body as SriSettingsDto)
        .problems,
    ).toBe(1);

    // SRI caído: se reintenta más tarde, sin marcarlo como rechazado.
    fake.mode = 'CAIDO';
    await http().post(`/api/sri/documents/${list[0]!.id}/retry`).set(bearer(st.owner)).expect(200);
    await worker.drain();
    let d = await prisma.electronicDoc.findUniqueOrThrow({ where: { id: list[0]!.id } });
    expect(d.status).toBe('PENDIENTE');
    expect(d.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());

    fake.mode = 'OK';
    await prisma.electronicDoc.update({ where: { id: d.id }, data: { nextAttemptAt: new Date() } });
    await worker.drain();
    d = await prisma.electronicDoc.findUniqueOrThrow({ where: { id: d.id } });
    expect(d.status).toBe('AUTORIZADO');
    const sentSale = fake.received.at(-1)!.xml;
    expect(sentSale).toContain('<razonSocialComprador>CONSUMIDOR FINAL</razonSocialComprador>');
    expect(sentSale).toContain('<formaPago>19</formaPago>');
    expect(sentSale).toContain('<importeTotal>11.50</importeTotal>');

    // Consumidor final sin correo: no se envía solo; el dueño puede mandarlo a un correo.
    expect(mailer.sent.every((m) => m.to === 'ana@example.com')).toBe(true);
    const emailUrl = `/api/sri/documents/${d.id}/email`;
    const noMail = (await http().post(emailUrl).set(bearer(st.owner)).send({}).expect(200))
      .body as { sent: boolean; reason?: string };
    expect(noMail).toMatchObject({ sent: false });
    await http().post(emailUrl).set(bearer(st.owner)).send({ email: 'no-es-correo' }).expect(400);
    // Un comprobante de otro negocio no se puede enviar.
    await http().post(emailUrl).set(bearer(sa.owner)).send({ email: 'x@example.com' }).expect(404);
    const ok = (
      await http()
        .post(emailUrl)
        .set(bearer(st.owner))
        .send({ email: 'luis@example.com' })
        .expect(200)
    ).body as { sent: boolean; to: string };
    expect(ok).toEqual({ sent: true, to: 'luis@example.com' });
    expect(mailer.sent.at(-1)!.subject).toContain('Factura');

    await http()
      .post(`/api/sales/${s1.id}/void`)
      .set(bearer(st.owner))
      .send({ reason: 'Talla equivocada', refundMethod: 'EFECTIVO' })
      .expect(200);
    await worker.drain();
    list = await docs(st);
    expect(list[0]).toMatchObject({
      kind: 'NOTA_CREDITO',
      status: 'AUTORIZADO',
      number: '001-001-000000001',
    });
    expect(fake.received.at(-1)!.xml).toContain(
      `<numDocModificado>${s1.number}</numDocModificado>`,
    );

    // Apagado: las ventas ya no generan comprobante electrónico.
    await http()
      .put('/api/sri/environment')
      .set(bearer(st.owner))
      .send({ environment: 'APAGADO' })
      .expect(200);
    await sell();
    expect(await docs(st)).toHaveLength(2);
  });
});

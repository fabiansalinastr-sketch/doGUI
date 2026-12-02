import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  type BillingIssuerDto,
  type ElectronicDocDto,
  type PlatformLoginResponse,
  type RegisterPaymentResponse,
  type SubscriptionPaymentDto,
} from '@dogui/shared';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { upsertPlatformAdmin } from '../src/admin/crear-admin';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { type Ambiente } from '../src/sri/comprobantes';
import { type MailMessage, Mailer } from '../src/sri/mailer';
import { type Autorizacion, type Recepcion, SriClient } from '../src/sri/sri-client';
import { SriWorker } from '../src/sri/sri.worker';
import { p12DePrueba } from '../src/sri/test-p12';
import {
  createTestRestaurant,
  deleteRestaurants,
  sessionsFor,
  type TestRestaurant,
} from './helpers';

class FakeSri extends SriClient {
  received: string[] = [];
  async recibir(_a: Ambiente, xml: string): Promise<Recepcion> {
    this.received.push(xml);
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

/** Factura de doGui por cada pago de suscripción: la emite la cuenta de doGui al negocio. */
describe('Factura de las suscripciones (e2e)', () => {
  const prisma = new PrismaClient();
  const fake = new FakeSri();
  const sent: MailMessage[] = [];
  const mailer = {
    configured: () => true,
    send: async (m: MailMessage) => {
      sent.push(m);
    },
  };
  let app: INestApplication;
  let worker: SriWorker;
  let dogui: TestRestaurant;
  let cliente: TestRestaurant;
  let sinRuc: TestRestaurant;
  let token: string;
  const email = `admin-${randomUUID().slice(0, 8)}@dogui.test`;
  const password = 'ClaveAdmin-2026';
  const http = () => request(app.getHttpServer());
  const asAdmin = () => ({ Authorization: `Bearer ${token}` });
  const pay = async (restaurantId: string, plan: 'MENSUAL' | 'ANUAL') =>
    (
      await http()
        .post(`/api/plataforma/restaurantes/${restaurantId}/pagos`)
        .set(asAdmin())
        .send({ plan, method: 'TRANSFERENCIA' })
        .expect(201)
    ).body as RegisterPaymentResponse;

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

    // Cuenta de doGui: RUC, firma y ambiente de pruebas, como cualquier negocio.
    dogui = await createTestRestaurant(prisma, 'dogui-emisor');
    const s = await sessionsFor(app, dogui);
    await http()
      .put('/api/sri/certificate')
      .set({ Authorization: `Bearer ${s.owner}` })
      .send({ p12Base64: p12DePrueba('firma-123').toString('base64'), password: 'firma-123' })
      .expect(200);
    await prisma.restaurant.update({
      where: { id: dogui.id },
      data: { ruc: '1790012345001', legalName: 'DOGUI S.A.S.', mainAddress: 'Quito' },
    });
    await http()
      .put('/api/sri/environment')
      .set({ Authorization: `Bearer ${s.owner}` })
      .send({ environment: 'PRUEBAS' })
      .expect(200);

    cliente = await createTestRestaurant(prisma, 'cliente-ruc');
    await prisma.restaurant.update({
      where: { id: cliente.id },
      data: { ruc: '0992345678001', legalName: 'PANADERIA SOL CIA. LTDA.' },
    });
    sinRuc = await createTestRestaurant(prisma, 'cliente-sin-ruc');

    await upsertPlatformAdmin(prisma, { name: 'Admin doGui', email, password });
    token = (
      (await http().post('/api/plataforma/login').send({ email, password }).expect(200))
        .body as PlatformLoginResponse
    ).accessToken;
  });

  afterAll(async () => {
    await prisma.platformConfig.deleteMany({ where: { id: 'main' } });
    // Primero los clientes (sus pagos), después la cuenta de doGui (sus facturas).
    await deleteRestaurants(prisma, [cliente.id, sinRuc.id]);
    await deleteRestaurants(prisma, [dogui.id]);
    await prisma.platformAdmin.deleteMany({ where: { email } });
    await prisma.$disconnect();
    await app.close();
  });

  it('sin emisor elegido: el pago se registra y avisa que no hubo factura', async () => {
    await prisma.platformConfig.deleteMany({ where: { id: 'main' } });
    const res = await pay(cliente.id, 'MENSUAL');
    expect(res.payment.invoice).toBeNull();
    expect(res.invoiceNotice).toMatch(/elige en la plataforma la cuenta de doGui/);
  });

  it('con la cuenta de doGui como emisor: factura al RUC del negocio, autorizada y por correo', async () => {
    const st = (
      await http()
        .put('/api/plataforma/facturacion')
        .set(asAdmin())
        .send({ issuerRestaurantId: dogui.id })
        .expect(200)
    ).body as BillingIssuerDto;
    expect(st.issuer).toMatchObject({ id: dogui.id, environment: 'PRUEBAS', problems: [] });

    sent.length = 0;
    const res = await pay(cliente.id, 'MENSUAL');
    expect(res.invoiceNotice).toBeNull();
    expect(res.payment.invoice).toMatchObject({ status: 'PENDIENTE', environment: 'PRUEBAS' });

    await worker.drain();
    const xml = fake.received.at(-1)!;
    expect(xml).toContain('<ruc>1790012345001</ruc>');
    expect(xml).toContain('<identificacionComprador>0992345678001</identificacionComprador>');
    expect(xml).toContain('PANADERIA SOL CIA. LTDA.');
    expect(xml).toContain('Suscripción doGui, plan mensual');
    expect(xml).toContain('<importeTotal>23.00</importeTotal>');

    const list = (
      await http()
        .get(`/api/plataforma/restaurantes/${cliente.id}/pagos`)
        .set(asAdmin())
        .expect(200)
    ).body as SubscriptionPaymentDto[];
    expect(list[0]!.invoice).toMatchObject({ status: 'AUTORIZADO' });
    expect(sent.some((m) => m.to === cliente.owner.email && /Factura/.test(m.subject))).toBe(true);

    const pdf = (
      await http()
        .get(`/api/plataforma/pagos/${list[0]!.id}/factura.pdf`)
        .set(asAdmin())
        .expect(200)
    ).body as { base64: string };
    expect(Buffer.from(pdf.base64, 'base64').subarray(0, 4).toString()).toBe('%PDF');

    // La cuenta de doGui ve la factura entre sus comprobantes, con el nombre del cliente.
    const s = await sessionsFor(app, dogui);
    const docs = (
      await http()
        .get('/api/sri/documents')
        .set({ Authorization: `Bearer ${s.owner}` })
        .expect(200)
    ).body as ElectronicDocDto[];
    expect(docs[0]).toMatchObject({
      customerName: 'PANADERIA SOL CIA. LTDA.',
      totalCents: 2300,
      status: 'AUTORIZADO',
    });
  });

  it('el pago sin factura se puede emitir después (p. ej. al configurar el emisor)', async () => {
    const list = (
      await http()
        .get(`/api/plataforma/restaurantes/${cliente.id}/pagos`)
        .set(asAdmin())
        .expect(200)
    ).body as SubscriptionPaymentDto[];
    const sinFactura = list.find((p) => p.invoice === null)!;
    const res = (
      await http().post(`/api/plataforma/pagos/${sinFactura.id}/factura`).set(asAdmin()).expect(200)
    ).body as { notice: string | null };
    expect(res.notice).toBeNull();
    await http().post(`/api/plataforma/pagos/${sinFactura.id}/factura`).set(asAdmin()).expect(400);
  });

  it('negocio sin RUC: consumidor final hasta $50; el anual de $230 pide el RUC', async () => {
    const mes = await pay(sinRuc.id, 'MENSUAL');
    expect(mes.invoiceNotice).toBeNull();
    await worker.drain();
    expect(fake.received.at(-1)).toContain(
      '<identificacionComprador>9999999999999</identificacionComprador>',
    );

    const anual = await pay(sinRuc.id, 'ANUAL');
    expect(anual.payment.invoice).toBeNull();
    expect(anual.invoiceNotice).toMatch(/no tiene RUC ni cédula/);
  });
});

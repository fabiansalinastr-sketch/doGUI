import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  type CommissionReportDto,
  localDateKey,
  type PlatformCreateRestaurantResponse,
  type PlatformLoginResponse,
  type SellerDto,
  type SubscriptionPaymentDto,
  TIMEZONE,
} from '@dogui/shared';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { upsertPlatformAdmin } from '../src/admin/crear-admin';
import { bootApp, deleteRestaurants } from './helpers';

/** Comisiones de los vendedores: $10 por venta, $2 por mes renovado (hasta el mes 12), $30 anual. */
describe('Comisiones (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let token: string;
  const created: string[] = [];
  const sellerIds: string[] = [];
  const email = `admin-${randomUUID().slice(0, 8)}@dogui.test`;
  const password = 'ClaveAdmin-2026';
  const month = localDateKey(new Date(), TIMEZONE).slice(0, 7);
  const http = () => request(app.getHttpServer());
  const asAdmin = () => ({ Authorization: `Bearer ${token}` });

  const newSeller = async (name: string) => {
    const s = (
      await http().post('/api/plataforma/vendedores').set(asAdmin()).send({ name }).expect(201)
    ).body as SellerDto;
    sellerIds.push(s.id);
    return s;
  };
  const newBusiness = async (sellerId?: string) => {
    const r = (
      await http()
        .post('/api/plataforma/restaurantes')
        .set(asAdmin())
        .send({
          name: `Taller ${randomUUID().slice(0, 6)}`,
          ownerName: 'Luis Vera',
          ownerEmail: `luis-${randomUUID().slice(0, 8)}@taller.test`,
          sellerId,
        })
        .expect(201)
    ).body as PlatformCreateRestaurantResponse;
    created.push(r.restaurantId);
    return r.restaurantId;
  };
  const pay = async (restaurantId: string, plan: 'MENSUAL' | 'ANUAL') =>
    (
      await http()
        .post(`/api/plataforma/restaurantes/${restaurantId}/pagos`)
        .set(asAdmin())
        .send({ plan, method: 'TRANSFERENCIA' })
        .expect(201)
    ).body.payment as SubscriptionPaymentDto;
  const report = async (mes = month) =>
    (await http().get(`/api/plataforma/comisiones?mes=${mes}`).set(asAdmin()).expect(200))
      .body as CommissionReportDto;
  const of = (r: CommissionReportDto, sellerId: string) =>
    r.sellers.find((x) => x.seller.id === sellerId);

  beforeAll(async () => {
    app = await bootApp();
    await upsertPlatformAdmin(prisma, { name: 'Admin doGui', email, password });
    token = (
      (await http().post('/api/plataforma/login').send({ email, password }).expect(200))
        .body as PlatformLoginResponse
    ).accessToken;
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, created);
    await prisma.sellerPayout.deleteMany({ where: { sellerId: { in: sellerIds } } });
    await prisma.seller.deleteMany({ where: { id: { in: sellerIds } } });
    await prisma.platformAdmin.deleteMany({ where: { email } });
    await prisma.$disconnect();
    await app.close();
  });

  it('venta, renovaciones y anual; sin vendedor no hay comisión', async () => {
    const s = await newSeller('Marta Gil');
    const mensual = await newBusiness(s.id);
    expect((await pay(mensual, 'MENSUAL')).commissionCents).toBe(1000);
    expect((await pay(mensual, 'MENSUAL')).commissionCents).toBe(200);
    expect((await pay(mensual, 'MENSUAL')).commissionCents).toBe(200);
    const anual = await newBusiness(s.id);
    expect((await pay(anual, 'ANUAL')).commissionCents).toBe(3000);
    // El anual ya cubre 12 meses: renovar mes 13 no paga comisión.
    expect((await pay(anual, 'MENSUAL')).commissionCents).toBe(0);
    const sinVendedor = await newBusiness();
    expect((await pay(sinVendedor, 'MENSUAL')).commissionCents).toBe(0);

    const mine = of(await report(), s.id)!;
    expect(mine).toMatchObject({
      sales: 2,
      renewals: 2,
      totalCents: 4400,
      paidCents: 0,
      pendingCents: 4400,
    });
    expect(mine.lines).toHaveLength(4);
    expect(mine.lines[0]).toMatchObject({ kind: 'VENTA', plan: 'MENSUAL', baseCents: 2000 });
  });

  it('cambiar de vendedor no reescribe lo ya ganado; lo nuevo va al nuevo', async () => {
    const a = await newSeller('Rita Mena');
    const b = await newSeller('Hugo Mena');
    const id = await newBusiness(a.id);
    await pay(id, 'MENSUAL');
    await http()
      .put(`/api/plataforma/restaurantes/${id}/vendedor`)
      .set(asAdmin())
      .send({ sellerId: b.id })
      .expect(204);
    await pay(id, 'MENSUAL');
    const r = await report();
    expect(of(r, a.id)).toMatchObject({ sales: 1, renewals: 0, totalCents: 1000 });
    expect(of(r, b.id)).toMatchObject({ sales: 0, renewals: 1, totalCents: 200 });
  });

  it('pagar al vendedor deja su pendiente en cero; lo que entra después vuelve a quedar pendiente', async () => {
    const s = await newSeller('Elsa Cruz');
    const id = await newBusiness(s.id);
    await pay(id, 'MENSUAL');
    const paid = (
      await http()
        .post('/api/plataforma/comisiones/pagar')
        .set(asAdmin())
        .send({ sellerId: s.id, month, reference: 'TRF-77' })
        .expect(200)
    ).body as CommissionReportDto;
    expect(of(paid, s.id)).toMatchObject({ totalCents: 1000, paidCents: 1000, pendingCents: 0 });
    expect(of(paid, s.id)!.payouts[0]).toMatchObject({ amountCents: 1000, reference: 'TRF-77' });
    // Nada pendiente: pagar de nuevo se niega.
    await http()
      .post('/api/plataforma/comisiones/pagar')
      .set(asAdmin())
      .send({ sellerId: s.id, month })
      .expect(400);

    await pay(id, 'MENSUAL');
    expect(of(await report(), s.id)).toMatchObject({
      totalCents: 1200,
      paidCents: 1000,
      pendingCents: 200,
    });
  });

  it('otro mes y validaciones', async () => {
    expect((await report('2020-01')).sellers).toEqual([]);
    await http().get('/api/plataforma/comisiones?mes=2020-13').set(asAdmin()).expect(400);
    await http().get('/api/plataforma/comisiones').expect(401);
    const now = (await http().get('/api/plataforma/comisiones').set(asAdmin()).expect(200))
      .body as CommissionReportDto;
    expect(now.month).toBe(month);
  });
});

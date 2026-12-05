import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  type LayawayDto,
  type LayawayRequestDto,
  type ProductDto,
  type PublicStoreDto,
  type PublicStoreLayawayDto,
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

describe('Tienda online: apartar desde la web (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let b: TestRestaurant;
  let sa: Sessions;
  let sb: Sessions;
  let slug = '';
  let polo: ProductDto;
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  const stockOf = async (variantId: string) =>
    (await prisma.productVariant.findUniqueOrThrow({ where: { id: variantId } })).stock;

  const apartar = (body: object) =>
    http()
      .post(`/api/tienda-publica/${slug}/apartados`)
      .send({
        clientId: randomUUID(),
        privacyAccepted: true,
        customerName: 'Ana Pérez',
        phone: '0987654321',
        items: [{ variantId: polo.variants[1]!.id, quantity: 1 }],
        ...body,
      });

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'aparA');
    b = await createTestRestaurant(prisma, 'aparB');
    await prisma.restaurant.updateMany({
      where: { id: { in: [a.id, b.id] } },
      data: { businessType: 'TIENDA', tiendaOnline: true },
    });
    slug = (await prisma.restaurant.findUniqueOrThrow({ where: { id: a.id } })).slug;
    sa = await sessionsFor(app, a);
    sb = await sessionsFor(app, b);
    polo = (
      await http()
        .post('/api/products')
        .set(bearer(sa.owner))
        .send({ name: 'Vestido lino', priceCents: 2500, sizes: ['S', 'M'], colors: ['Azul'] })
        .expect(201)
    ).body as ProductDto;
    await http()
      .post('/api/stock/entries')
      .set(bearer(sa.owner))
      .send({ lines: [{ variantId: polo.variants[1]!.id, quantity: 2, unitCostCents: 1200 }] })
      .expect(200);
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id, b.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('la tienda ofrece apartar con sus días; el dueño lo cambia', async () => {
    const c = (await http().get(`/api/tienda-publica/${slug}`).expect(200)).body as PublicStoreDto;
    expect(c).toMatchObject({ apartar: true, apartarDias: 3 });
    await http()
      .patch('/api/store-online')
      .set(bearer(sa.owner))
      .send({ apartarDias: 0 })
      .expect(400);
    await http()
      .patch('/api/store-online')
      .set(bearer(sa.owner))
      .send({ apartarDias: 5 })
      .expect(200);
  });

  it('valida privacidad, stock y no reserva nada hasta confirmar', async () => {
    await apartar({ privacyAccepted: false }).expect(400);
    await apartar({ items: [{ variantId: polo.variants[0]!.id, quantity: 1 }] }).expect(409);
    await apartar({ items: [{ variantId: polo.variants[1]!.id, quantity: 3 }] }).expect(409);
    const clientId = randomUUID();
    const r = (await apartar({ clientId }).expect(200)).body as PublicStoreLayawayDto;
    expect(r).toMatchObject({ status: 'RECIBIDO', number: null, totalCents: 2500, holdDays: 5 });
    // Reintento del mismo celular: la misma solicitud.
    const again = (await apartar({ clientId }).expect(200)).body as PublicStoreLayawayDto;
    expect(again.trackingToken).toBe(r.trackingToken);
    expect(await stockOf(polo.variants[1]!.id)).toBe(2);
    // Máximo de solicitudes sin confirmar por celular.
    await apartar({}).expect(200);
    await apartar({}).expect(409);
  });

  it('aparece en la app; confirmarlo crea el apartado y separa la prenda', async () => {
    await http().get('/api/layaway-requests').set(bearer(sa.waiter)).expect(403);
    const list = (await http().get('/api/layaway-requests').set(bearer(sa.cashier)).expect(200))
      .body as LayawayRequestDto[];
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ customerName: 'Ana Pérez', phone: '0987654321' });
    expect(list[0]!.items[0]).toMatchObject({ productName: 'Vestido lino', stock: 2 });
    // Otra tienda no la ve ni la puede confirmar.
    const other = (await http().get('/api/layaway-requests').set(bearer(sb.cashier)).expect(200))
      .body as LayawayRequestDto[];
    expect(other).toHaveLength(0);
    await http()
      .post(`/api/layaway-requests/${list[0]!.id}/confirm`)
      .set(bearer(sb.cashier))
      .expect(404);

    const { layawayId } = (
      await http()
        .post(`/api/layaway-requests/${list[0]!.id}/confirm`)
        .set(bearer(sa.cashier))
        .expect(200)
    ).body as { layawayId: string };
    // Confirmar dos veces no crea otro apartado.
    const twice = (
      await http()
        .post(`/api/layaway-requests/${list[0]!.id}/confirm`)
        .set(bearer(sa.cashier))
        .expect(200)
    ).body as { layawayId: string };
    expect(twice.layawayId).toBe(layawayId);
    const l = (await http().get(`/api/layaways/${layawayId}`).set(bearer(sa.cashier)).expect(200))
      .body as LayawayDto;
    expect(l).toMatchObject({ status: 'ACTIVO', paidCents: 0, totalCents: 2500 });
    expect(l.dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(l.notes).toContain('tienda online');
    expect(await stockOf(polo.variants[1]!.id)).toBe(1);

    const token = (await prisma.layawayRequest.findUniqueOrThrow({ where: { id: list[0]!.id } }))
      .trackingToken;
    const seen = (await http().get(`/api/tienda-publica/apartado/${token}`).expect(200))
      .body as PublicStoreLayawayDto;
    expect(seen).toMatchObject({ status: 'APARTADO', number: l.number, dueDate: l.dueDate });
  });

  it('rechazar: el cliente ve el motivo', async () => {
    const [pending] = (
      await http().get('/api/layaway-requests').set(bearer(sa.cashier)).expect(200)
    ).body as LayawayRequestDto[];
    await http()
      .post(`/api/layaway-requests/${pending!.id}/reject`)
      .set(bearer(sa.cashier))
      .send({ reason: 'x' })
      .expect(400);
    await http()
      .post(`/api/layaway-requests/${pending!.id}/reject`)
      .set(bearer(sa.cashier))
      .send({ reason: 'Ya no queda en esa talla' })
      .expect(204);
    await http()
      .post(`/api/layaway-requests/${pending!.id}/confirm`)
      .set(bearer(sa.cashier))
      .expect(409);
    const token = (await prisma.layawayRequest.findUniqueOrThrow({ where: { id: pending!.id } }))
      .trackingToken;
    const seen = (await http().get(`/api/tienda-publica/apartado/${token}`).expect(200))
      .body as PublicStoreLayawayDto;
    expect(seen).toMatchObject({ status: 'RECHAZADO', reason: 'Ya no queda en esa talla' });
    await http().get('/api/tienda-publica/apartado/no-existe').expect(404);
  });

  it('el dueño puede apagar los apartados por internet', async () => {
    await http()
      .patch('/api/store-online')
      .set(bearer(sa.owner))
      .send({ apartar: false })
      .expect(200);
    await apartar({ phone: '0999999999' }).expect(400);
  });
});

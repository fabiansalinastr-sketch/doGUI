import { type INestApplication } from '@nestjs/common';
import {
  type BarcodeLookupDto,
  type InventorySummaryDto,
  isValidEan13,
  type KardexDto,
  type MeResponse,
  type ProductDto,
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

describe('Tienda: productos, variantes y kardex (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let a: TestRestaurant;
  let b: TestRestaurant;
  let sa: Sessions;
  let sb: Sessions;
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());
  let jean: ProductDto;

  beforeAll(async () => {
    app = await bootApp();
    a = await createTestRestaurant(prisma, 'tiendaA');
    b = await createTestRestaurant(prisma, 'tiendaB');
    await prisma.restaurant.updateMany({
      where: { id: { in: [a.id, b.id] } },
      data: { businessType: 'TIENDA' },
    });
    sa = await sessionsFor(app, a);
    sb = await sessionsFor(app, b);
  });

  afterAll(async () => {
    await deleteRestaurants(prisma, [a.id, b.id]);
    await prisma.$disconnect();
    await app.close();
  });

  it('la sesión indica que es una tienda', async () => {
    const me = (await http().get('/api/auth/me').set(bearer(sa.owner)).expect(200))
      .body as MeResponse;
    expect(me.restaurant.businessType).toBe('TIENDA');
  });

  it('crea un producto con su tabla talla × color y códigos EAN-13 propios', async () => {
    jean = (
      await http()
        .post('/api/products')
        .set(bearer(sa.owner))
        .send({
          name: 'Jean slim',
          brand: 'Andes',
          priceCents: 3500,
          sizes: ['30', '32', ' 32 '],
          colors: ['Azul', 'Negro'],
        })
        .expect(201)
    ).body as ProductDto;
    expect(jean.sizes).toEqual(['30', '32']);
    expect(jean.variants.map((v) => `${v.size}/${v.color}`)).toEqual([
      '30/Azul',
      '30/Negro',
      '32/Azul',
      '32/Negro',
    ]);
    const codes = jean.variants.map((v) => v.barcode);
    expect(new Set(codes).size).toBe(4);
    expect(codes.every((c) => c.startsWith('20') && isValidEan13(c))).toBe(true);
    // Otros roles no administran inventario.
    await http().get('/api/products').set(bearer(sa.waiter)).expect(403);
  });

  it('entrada de mercadería: sube el stock y calcula el costo promedio', async () => {
    const v = jean.variants[0]!;
    const entry = (lines: object[]) =>
      http().post('/api/stock/entries').set(bearer(sa.owner)).send({ note: 'Proveedor X', lines });
    await entry([{ variantId: v.id, quantity: 10, unitCostCents: 1500 }]).expect(200);
    await entry([{ variantId: v.id, quantity: 10, unitCostCents: 1700 }]).expect(200);
    const p = (await http().get(`/api/products/${jean.id}`).set(bearer(sa.owner)).expect(200))
      .body as ProductDto;
    expect(p.variants[0]).toMatchObject({ stock: 20, costCents: 1600 });
    expect(p.totalStock).toBe(20);
    await entry([{ variantId: v.id, quantity: 0, unitCostCents: 100 }]).expect(400);
  });

  it('ajuste con motivo y kardex con cada movimiento', async () => {
    const v = jean.variants[0]!;
    await http()
      .post('/api/stock/adjust')
      .set(bearer(sa.owner))
      .send({ variantId: v.id, newStock: 18, note: '' })
      .expect(400);
    await http()
      .post('/api/stock/adjust')
      .set(bearer(sa.owner))
      .send({ variantId: v.id, newStock: 18, note: 'Conteo: 2 dañados' })
      .expect(200);
    const k = (await http().get(`/api/variants/${v.id}/kardex`).set(bearer(sa.owner)).expect(200))
      .body as KardexDto;
    expect(k.moves.map((m) => [m.kind, m.quantity, m.stockAfter])).toEqual([
      ['AJUSTE', -2, 18],
      ['ENTRADA', 10, 20],
      ['ENTRADA', 10, 10],
    ]);
    // El ajuste no cambia el costo promedio.
    expect(k.moves[0]!.costAfter).toBe(1600);
  });

  it('buscar por código, mínimo de stock y resumen del inventario', async () => {
    const v = jean.variants[0]!;
    const found = (
      await http().get(`/api/variants/codigo/${v.barcode}`).set(bearer(sa.owner)).expect(200)
    ).body as BarcodeLookupDto;
    expect(found).toMatchObject({ productName: 'Jean slim', variant: { id: v.id } });
    // Mínimo de 2 en una talla sin stock → aparece como stock bajo.
    await http()
      .patch(`/api/variants/${jean.variants[3]!.id}`)
      .set(bearer(sa.owner))
      .send({ minStock: 2 })
      .expect(200);
    const s = (await http().get('/api/inventory/summary').set(bearer(sa.owner)).expect(200))
      .body as InventorySummaryDto;
    expect(s).toMatchObject({ products: 1, units: 18, valueCostCents: 18 * 1600 });
    expect(s.valueSaleCents).toBe(18 * 3500);
    expect(s.lowStock.map((l) => l.label)).toEqual(['32 · Negro']);
  });

  it('quitar una talla deja sus prendas inactivas (con historial) y agregar crea nuevas', async () => {
    const p = (
      await http()
        .patch(`/api/products/${jean.id}`)
        .set(bearer(sa.owner))
        .send({ sizes: ['32', '34'] })
        .expect(200)
    ).body as ProductDto;
    const active = p.variants.filter((v) => v.active).map((v) => `${v.size}/${v.color}`);
    expect(active).toEqual(['32/Azul', '32/Negro', '34/Azul', '34/Negro']);
    expect(p.variants.filter((v) => !v.active)).toHaveLength(2);
    // Lo inactivo no cuenta en el stock total.
    expect(p.totalStock).toBe(0);
  });

  it('el código de barras es único en la tienda; otra tienda no ve nada', async () => {
    const [x, y] = jean.variants;
    await http()
      .patch(`/api/variants/${y!.id}`)
      .set(bearer(sa.owner))
      .send({ barcode: x!.barcode })
      .expect(409);
    await http()
      .patch(`/api/variants/${y!.id}`)
      .set(bearer(sa.owner))
      .send({ barcode: '7861234567890' })
      .expect(200);
    expect((await http().get('/api/products').set(bearer(sb.owner)).expect(200)).body).toEqual([]);
    await http().get(`/api/products/${jean.id}`).set(bearer(sb.owner)).expect(404);
    await http()
      .post('/api/stock/entries')
      .set(bearer(sb.owner))
      .send({ lines: [{ variantId: x!.id, quantity: 5, unitCostCents: 100 }] })
      .expect(400);
  });

  it('la búsqueda no distingue tildes ni mayúsculas', async () => {
    await http()
      .post('/api/products')
      .set(bearer(sa.owner))
      .send({ name: 'Pantalón', priceCents: 2000, sizes: [], colors: ['Azul'] })
      .expect(201);
    const found = (await http().get('/api/products?q=PANTALON').set(bearer(sa.owner)).expect(200))
      .body as ProductDto[];
    expect(found.map((p) => p.name)).toEqual(['Pantalón']);
    const byCode = (
      await http()
        .get(`/api/products?q=${found[0]!.variants[0]!.barcode}`)
        .set(bearer(sa.owner))
        .expect(200)
    ).body as ProductDto[];
    expect(byCode.map((p) => p.name)).toEqual(['Pantalón']);
  });

  it('archivar y restaurar un producto', async () => {
    await http().post(`/api/products/${jean.id}/archive`).set(bearer(sa.owner)).expect(200);
    expect(
      ((await http().get('/api/products').set(bearer(sa.owner))).body as ProductDto[]).map(
        (p) => p.name,
      ),
    ).toEqual(['Pantalón']);
    const archived = (await http().get('/api/products?archivados=1').set(bearer(sa.owner)))
      .body as ProductDto[];
    expect(archived.map((p) => p.name)).toEqual(['Jean slim']);
    await http().post(`/api/products/${jean.id}/restore`).set(bearer(sa.owner)).expect(200);
  });
});

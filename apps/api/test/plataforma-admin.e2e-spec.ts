import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import {
  type LoginResponse,
  type MeResponse,
  type PlatformCreateRestaurantResponse,
  type PlatformEnterResponse,
  type PlatformLoginResponse,
  type PlatformOverviewDto,
  type PlatformResetPasswordResponse,
} from '@dogui/shared';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { upsertPlatformAdmin } from '../src/admin/crear-admin';
import { resetOwnerPassword } from '../src/admin/restablecer-clave';
import {
  bootApp,
  createTestRestaurant,
  deleteRestaurants,
  linkDevice,
  loginOwner,
  loginPin,
  type TestRestaurant,
} from './helpers';

/** Panel del administrador de doGui: ve todos los restaurantes, los crea y los suspende. */
describe('Plataforma doGui (e2e)', () => {
  const prisma = new PrismaClient();
  let app: INestApplication;
  let r: TestRestaurant;
  const created: string[] = [];
  const email = `admin-${randomUUID().slice(0, 8)}@dogui.test`;
  const password = 'ClaveAdmin-2026';
  let token: string;
  const http = () => request(app.getHttpServer());
  const asAdmin = () => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    app = await bootApp();
    r = await createTestRestaurant(prisma, 'plataforma-admin');
    await upsertPlatformAdmin(prisma, { name: 'Admin doGui', email, password });
  });

  afterAll(async () => {
    await prisma.platformAdmin.deleteMany({ where: { email } });
    await deleteRestaurants(prisma, [r.id, ...created]);
    await prisma.$disconnect();
    await app.close();
  });

  it('el administrador entra con su correo; con otra clave no', async () => {
    await http().post('/api/plataforma/login').send({ email, password: 'otra-clave' }).expect(401);
    const res = (await http().post('/api/plataforma/login').send({ email, password }).expect(200))
      .body as PlatformLoginResponse;
    expect(res.admin).toMatchObject({ name: 'Admin doGui', email });
    token = res.accessToken;
    await http().get('/api/plataforma/me').set(asAdmin()).expect(200);
  });

  it('las sesiones no se mezclan: restaurante ≠ plataforma', async () => {
    const owner = (await loginOwner(app, r)).accessToken;
    // Un dueño no entra a la plataforma…
    await http().get('/api/plataforma/resumen').set('Authorization', `Bearer ${owner}`).expect(401);
    // …y el token de plataforma no sirve en las rutas de un restaurante.
    await http().get('/api/menu').set(asAdmin()).expect(401);
    await http().get('/api/plataforma/resumen').expect(401);
  });

  it('el resumen muestra restaurantes, usuarios y si los dueños tienen PIN (nunca el PIN)', async () => {
    const res = await http().get('/api/plataforma/resumen').set(asAdmin()).expect(200);
    const body = res.body as PlatformOverviewDto;
    const mine = body.restaurants.find((x) => x.id === r.id)!;
    expect(mine.users).toMatchObject({
      DUENO: 1,
      MESERO: 1,
      COCINA: 1,
      CAJERO: 1,
      SUPERVISOR: 0,
      REPARTIDOR: 0,
    });
    expect(mine.owners).toEqual([
      expect.objectContaining({ email: r.owner.email, hasPin: true, active: true }),
    ]);
    expect(mine.suspendedAt).toBeNull();
    expect(body.totals.restaurants).toBeGreaterThanOrEqual(1);
    // Ningún hash ni PIN sale de la API.
    expect(res.text).not.toMatch(/pinHash|passwordHash|pinLookup|\$2[aby]\$/);
    expect(res.text).not.toContain(r.owner.pin);
  });

  it('crea un restaurante nuevo con su dueño', async () => {
    const ownerEmail = `nuevo-${randomUUID().slice(0, 8)}@dogui.test`;
    const res = (
      await http()
        .post('/api/plataforma/restaurantes')
        .set(asAdmin())
        .send({ name: 'Nuevo Local', ownerName: 'Luis Vera', ownerEmail, ownerPin: '2468' })
        .expect(201)
    ).body as PlatformCreateRestaurantResponse;
    created.push(res.restaurantId);
    expect(res.generatedPassword).toMatch(/^.{12}$/);
    await http()
      .post('/api/auth/login')
      .send({ email: ownerEmail, password: res.generatedPassword })
      .expect(200);

    // Mismo correo: el segundo local se agrega a la cuenta del dueño (la plataforma cobra por local).
    const second = (
      await http()
        .post('/api/plataforma/restaurantes')
        .set(asAdmin())
        .send({ name: 'Otro', ownerName: 'Luis Vera', ownerEmail })
        .expect(201)
    ).body as PlatformCreateRestaurantResponse;
    created.push(second.restaurantId);
    expect(second).toMatchObject({ joinedExistingAccount: true, generatedPassword: null });
    expect(
      await prisma.restaurant.findUniqueOrThrow({
        where: { id: second.restaurantId },
        select: { plan: true },
      }),
    ).toEqual({ plan: 'PRUEBA' });
    await http()
      .post('/api/plataforma/restaurantes')
      .set(asAdmin())
      .send({
        name: 'Otro',
        ruc: '0991234579001',
        ownerName: 'Xavier Mora',
        ownerEmail: 'z@dogui.test',
      })
      .expect(400);
  });

  it('suspender bloquea el ingreso, el PIN y la renovación; reactivar lo devuelve', async () => {
    const session = await loginOwner(app, r);
    const { deviceToken } = await linkDevice(app, session.accessToken);

    await http()
      .post(`/api/plataforma/restaurantes/${r.id}/suspender`)
      .set(asAdmin())
      .send({ reason: 'Falta de pago' })
      .expect(204);

    const blocked = await http()
      .post('/api/auth/login')
      .send({ email: r.owner.email, password: r.owner.password })
      .expect(403);
    expect((blocked.body as { message: string }).message).toMatch(/suspendido/);
    await loginPin(app, deviceToken, r.waiter.pin).expect(403);
    // La sesión abierta ya no se puede renovar.
    await http()
      .post('/api/auth/refresh')
      .send({ refreshToken: session.refreshToken })
      .expect((res) => expect([401, 403]).toContain(res.status));

    const overview = (await http().get('/api/plataforma/resumen').set(asAdmin()).expect(200))
      .body as PlatformOverviewDto;
    expect(overview.restaurants.find((x) => x.id === r.id)).toMatchObject({
      suspendedReason: 'Falta de pago',
    });

    // Queda registrado en el historial del restaurante.
    const ev = await prisma.domainEvent.findFirst({
      where: { restaurantId: r.id, type: 'plataforma.restaurante_suspendido' },
    });
    expect(ev?.payload).toMatchObject({ reason: 'Falta de pago', adminEmail: email });

    await http().post(`/api/plataforma/restaurantes/${r.id}/reactivar`).set(asAdmin()).expect(204);
    const back = (
      await http()
        .post('/api/auth/login')
        .send({ email: r.owner.email, password: r.owner.password })
        .expect(200)
    ).body as LoginResponse;
    expect(back.user.role).toBe('DUENO');
  });

  it('archivar oculta el negocio y bloquea el acceso; restaurar lo devuelve; eliminar lo borra', async () => {
    const ownerEmail = `baja-${randomUUID().slice(0, 8)}@dogui.test`;
    const create = async (name: string) =>
      (
        await http()
          .post('/api/plataforma/restaurantes')
          .set(asAdmin())
          .send({ name, ownerName: 'Rosa Baja', ownerEmail })
          .expect(201)
      ).body as PlatformCreateRestaurantResponse;
    const first = await create('Sigue Abierto');
    const closed = await create('Ya Cerró');
    created.push(first.restaurantId, closed.restaurantId);
    const password = first.generatedPassword!;
    const login = async () =>
      (await http().post('/api/auth/login').send({ email: ownerEmail, password }).expect(200))
        .body as LoginResponse;
    expect((await login()).locales).toHaveLength(2);

    // Eliminar exige archivar antes.
    await http()
      .post(`/api/plataforma/restaurantes/${closed.restaurantId}/eliminar`)
      .set(asAdmin())
      .send({ confirmName: 'Ya Cerró' })
      .expect(400);

    await http()
      .post(`/api/plataforma/restaurantes/${closed.restaurantId}/archivar`)
      .set(asAdmin())
      .expect(204);
    await http()
      .post(`/api/plataforma/restaurantes/${closed.restaurantId}/archivar`)
      .set(asAdmin())
      .expect(409);
    // «Reactivar» no sirve para un archivado: se restaura.
    await http()
      .post(`/api/plataforma/restaurantes/${closed.restaurantId}/reactivar`)
      .set(asAdmin())
      .expect(409);

    // Sale de «Mis locales» y no se puede entrar a él; el otro local sigue igual.
    const after = await login();
    expect(after.locales?.map((l) => l.id)).toEqual([first.restaurantId]);
    await http()
      .post('/api/auth/login')
      .send({ email: ownerEmail, password, restaurantId: closed.restaurantId })
      .expect((res) => expect([403]).toContain(res.status));
    await http()
      .post(`/api/plataforma/restaurantes/${closed.restaurantId}/entrar`)
      .set(asAdmin())
      .expect(400);

    const overview = (await http().get('/api/plataforma/resumen').set(asAdmin()).expect(200))
      .body as PlatformOverviewDto;
    const row = overview.restaurants.find((x) => x.id === closed.restaurantId)!;
    expect(row.archivedAt).not.toBeNull();
    expect(row.subscriptionPayments).toBe(0);
    expect(overview.totals.archived).toBeGreaterThanOrEqual(1);
    expect(overview.totals.restaurants).toBe(
      overview.restaurants.length - overview.totals.archived,
    );
    const ev = await prisma.domainEvent.findFirst({
      where: { restaurantId: closed.restaurantId, type: 'plataforma.restaurante_archivado' },
    });
    expect(ev?.payload).toMatchObject({ adminEmail: email });

    // Restaurar: vuelve a «Mis locales».
    await http()
      .post(`/api/plataforma/restaurantes/${closed.restaurantId}/restaurar`)
      .set(asAdmin())
      .expect(204);
    expect((await login()).locales).toHaveLength(2);

    // Un negocio que pagó la suscripción no se elimina: se queda archivado.
    await http()
      .post(`/api/plataforma/restaurantes/${closed.restaurantId}/archivar`)
      .set(asAdmin())
      .expect(204);
    const now = new Date();
    const payment = await prisma.subscriptionPayment.create({
      data: {
        restaurantId: closed.restaurantId,
        plan: 'MENSUAL',
        baseCents: 2000,
        ivaCents: 300,
        totalCents: 2300,
        periodStart: now,
        periodEnd: now,
        method: 'EFECTIVO',
      },
    });
    const paid = await http()
      .post(`/api/plataforma/restaurantes/${closed.restaurantId}/eliminar`)
      .set(asAdmin())
      .send({ confirmName: 'Ya Cerró' })
      .expect(400);
    expect((paid.body as { message: string }).message).toMatch(/pagos de suscripción/);
    await prisma.subscriptionPayment.delete({ where: { id: payment.id } });

    // Con otro nombre no se borra; con el nombre exacto, sí (y solo ese local).
    await http()
      .post(`/api/plataforma/restaurantes/${closed.restaurantId}/eliminar`)
      .set(asAdmin())
      .send({ confirmName: 'Sigue Abierto' })
      .expect(400);
    await http()
      .post(`/api/plataforma/restaurantes/${closed.restaurantId}/eliminar`)
      .set(asAdmin())
      .send({ confirmName: 'Ya Cerró' })
      .expect(204);
    expect(await prisma.restaurant.count({ where: { id: closed.restaurantId } })).toBe(0);
    expect(await prisma.user.count({ where: { restaurantId: closed.restaurantId } })).toBe(0);
    // La cuenta del dueño sigue sirviendo para su otro local.
    expect((await login()).locales?.map((l) => l.id)).toEqual([first.restaurantId]);
  });

  it('restablece la contraseña de un dueño: la vieja deja de servir y se cierran sus sesiones', async () => {
    const session = await loginOwner(app, r);
    const res = (
      await http()
        .post(`/api/plataforma/duenos/${r.owner.id}/restablecer-clave`)
        .set(asAdmin())
        .expect(200)
    ).body as PlatformResetPasswordResponse;
    expect(res).toMatchObject({ email: r.owner.email, ownerName: r.owner.name });
    expect(res.generatedPassword).toMatch(/^.{12}$/);
    expect(res.sessionsClosed).toBeGreaterThanOrEqual(1);

    await http()
      .post('/api/auth/login')
      .send({ email: r.owner.email, password: r.owner.password })
      .expect(401);
    await http().post('/api/auth/refresh').send({ refreshToken: session.refreshToken }).expect(401);
    await http()
      .post('/api/auth/login')
      .send({ email: r.owner.email, password: res.generatedPassword })
      .expect(200);

    // Un empleado (sin correo) no tiene contraseña que restablecer; un dueño no puede usar esto.
    await http()
      .post(`/api/plataforma/duenos/${r.waiter.id}/restablecer-clave`)
      .set(asAdmin())
      .expect(400);
    await http()
      .post(`/api/plataforma/duenos/${r.owner.id}/restablecer-clave`)
      .set('Authorization', `Bearer ${session.accessToken}`)
      .expect(401);

    // El comando de servidor hace lo mismo por correo; aquí devuelve la clave original.
    const cli = await resetOwnerPassword(
      prisma,
      { email: r.owner.email! },
      { password: r.owner.password },
    );
    expect(cli.generatedPassword).toBeNull();
    await http()
      .post('/api/auth/login')
      .send({ email: r.owner.email, password: r.owner.password })
      .expect(200);
    await expect(resetOwnerPassword(prisma, { email: 'nadie@dogui.test' })).rejects.toThrow(
      /No existe ningún usuario/,
    );
  });

  it('muestra el último respaldo registrado', async () => {
    const run = await prisma.backupRun.create({
      data: { file: 'dogui-prueba.dump', sizeBytes: BigInt(2_500_000) },
    });
    try {
      const body = (await http().get('/api/plataforma/resumen').set(asAdmin()).expect(200))
        .body as PlatformOverviewDto;
      expect(body.lastBackup).toMatchObject({ file: 'dogui-prueba.dump', sizeBytes: 2_500_000 });
    } finally {
      await prisma.backupRun.delete({ where: { id: run.id } });
    }
  });

  it('entrar como dueño: solo la plataforma, queda registrado y se puede usar el negocio', async () => {
    const owner = (await loginOwner(app, r)).accessToken;
    await http()
      .post(`/api/plataforma/restaurantes/${r.id}/entrar`)
      .set('Authorization', `Bearer ${owner}`)
      .expect(401);
    const res = (
      await http().post(`/api/plataforma/restaurantes/${r.id}/entrar`).set(asAdmin()).expect(200)
    ).body as PlatformEnterResponse;
    expect(res).toMatchObject({
      user: { role: 'DUENO', restaurantId: r.id },
      businessType: 'RESTAURANTE',
    });
    const me = (
      await http().get('/api/auth/me').set('Authorization', `Bearer ${res.accessToken}`).expect(200)
    ).body as MeResponse;
    expect(me.restaurant.id).toBe(r.id);
    const ev = await prisma.domainEvent.findFirst({
      where: { restaurantId: r.id, type: 'plataforma.acceso_como_dueno' },
    });
    expect(ev?.payload).toMatchObject({ adminEmail: email });
    await http()
      .post(`/api/plataforma/restaurantes/${randomUUID()}/entrar`)
      .set(asAdmin())
      .expect(404);
  });
});

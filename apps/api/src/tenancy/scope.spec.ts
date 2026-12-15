import { scopeArgs, TENANT_MODELS, TenantViolationError } from './scope';

const A = 'aaaaaaaa-0000-4000-8000-000000000000';
const B = 'bbbbbbbb-0000-4000-8000-000000000000';

describe('scopeArgs — aislamiento entre restaurantes', () => {
  it.each(['findMany', 'findFirst', 'count', 'aggregate', 'groupBy', 'updateMany', 'deleteMany'])(
    '%s agrega restaurantId al where',
    (op) => {
      expect(scopeArgs('Dish', op, { where: { available: true } }, A)).toMatchObject({
        where: { available: true, restaurantId: A },
      });
    },
  );

  it('findMany sin argumentos también queda filtrado', () => {
    expect(scopeArgs('Order', 'findMany', undefined, A)).toEqual({ where: { restaurantId: A } });
  });

  it('findUnique por id agrega restaurantId (otro restaurante → no encuentra nada)', () => {
    expect(scopeArgs('User', 'findUnique', { where: { id: 'x' } }, A)).toEqual({
      where: { id: 'x', restaurantId: A },
    });
  });

  it('pisa un restaurantId ajeno en el where', () => {
    expect(scopeArgs('Dish', 'findMany', { where: { restaurantId: B } }, A)).toEqual({
      where: { restaurantId: A },
    });
  });

  it('update/delete por id quedan limitados al restaurante', () => {
    expect(scopeArgs('Dish', 'update', { where: { id: 'x' }, data: { priceCents: 1 } }, A)).toEqual(
      { where: { id: 'x', restaurantId: A }, data: { priceCents: 1 } },
    );
    expect(scopeArgs('Dish', 'delete', { where: { id: 'x' } }, A)).toEqual({
      where: { id: 'x', restaurantId: A },
    });
  });

  it('create fija el restaurantId', () => {
    expect(scopeArgs('Station', 'create', { data: { name: 'Cocina' } }, A)).toEqual({
      data: { name: 'Cocina', restaurantId: A },
    });
  });

  it('create con restaurantId ajeno falla', () => {
    expect(() =>
      scopeArgs('Station', 'create', { data: { name: 'X', restaurantId: B } }, A),
    ).toThrow(TenantViolationError);
  });

  it('create con la relación "restaurant" falla (evita saltarse el filtro)', () => {
    expect(() =>
      scopeArgs(
        'Station',
        'create',
        { data: { name: 'X', restaurant: { connect: { id: B } } } },
        A,
      ),
    ).toThrow(TenantViolationError);
  });

  it('createMany fija el restaurantId en cada fila', () => {
    const out = scopeArgs('Category', 'createMany', { data: [{ name: 'a' }, { name: 'b' }] }, A);
    expect(out.data).toEqual([
      { name: 'a', restaurantId: A },
      { name: 'b', restaurantId: A },
    ]);
  });

  it('update no puede mover un registro a otro restaurante', () => {
    expect(() =>
      scopeArgs('Dish', 'update', { where: { id: 'x' }, data: { restaurantId: B } }, A),
    ).toThrow(TenantViolationError);
  });

  it('upsert filtra el where y fija el restaurantId del create', () => {
    expect(
      scopeArgs('Customer', 'upsert', { where: { id: 'x' }, create: { name: 'n' }, update: {} }, A),
    ).toEqual({
      where: { id: 'x', restaurantId: A },
      create: { name: 'n', restaurantId: A },
      update: {},
    });
  });

  describe('Restaurant', () => {
    it('solo se lee el propio', () => {
      expect(scopeArgs('Restaurant', 'findUnique', { where: { id: A } }, A)).toEqual({
        where: { id: A },
      });
      expect(scopeArgs('Restaurant', 'findFirst', {}, A)).toEqual({ where: { id: A } });
    });

    it('pedir otro restaurante falla', () => {
      expect(() => scopeArgs('Restaurant', 'findUnique', { where: { id: B } }, A)).toThrow(
        TenantViolationError,
      );
    });

    it.each(['create', 'createMany', 'delete', 'deleteMany', 'upsert'])(
      '%s está prohibido',
      (op) => {
        expect(() => scopeArgs('Restaurant', op, { data: {} }, A)).toThrow(TenantViolationError);
      },
    );
  });

  it('todos los modelos de negocio están cubiertos', () => {
    expect([...TENANT_MODELS].sort()).toEqual(
      [
        'Bill',
        'CashSession',
        'Category',
        'Customer',
        'Device',
        'PushSubscription',
        'DiningTable',
        'DomainEvent',
        'Dish',
        'Invoice',
        'CreditNote',
        'MediaFile',
        'Product',
        'ProductVariant',
        'StockMovement',
        'Sale',
        'SaleItem',
        'SalePayment',
        'StoreOrder',
        'StoreOrderItem',
        'DeliveryZone',
        'WebOrder',
        'DriverLocation',
        'Layaway',
        'LayawayItem',
        'LayawayPayment',
        'LayawayRequest',
        'SaleTicket',
        'SriSettings',
        'ElectronicDoc',
        'Ingredient',
        'RecipeItem',
        'IngredientPurchase',
        'IngredientMovement',
        'KitchenCount',
        'OptionRecipeItem',
        'SubscriptionPayment',
        'TableRequest',
        'Order',
        'OrderItem',
        'OrderRound',
        'Payment',
        'RefreshToken',
        'Station',
        'User',
      ].sort(),
    );
  });
});

describe('modelos de la plataforma', () => {
  it('un restaurante no puede leer las cuentas de administrador de doGui', () => {
    expect(() => scopeArgs('PlatformAdmin', 'findMany', {}, A)).toThrow(TenantViolationError);
  });
  it('las cuentas de dueño (varios locales) no se tocan con el cliente filtrado', () => {
    for (const op of ['findMany', 'findUnique', 'update', 'create', 'deleteMany']) {
      expect(() => scopeArgs('Account', op, {}, A)).toThrow(TenantViolationError);
    }
  });
});

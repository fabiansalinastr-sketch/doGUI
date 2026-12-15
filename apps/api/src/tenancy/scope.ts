/**
 * Reescribe los argumentos de una operación de Prisma para limitarla a un restaurante.
 * Función pura (sin Prisma ni Nest) para poder probarla de forma exhaustiva.
 *
 * Reglas:
 *  - Lecturas, actualizaciones y borrados: se agrega `restaurantId` al `where` (pisando cualquier
 *    valor que viniera, así nunca se puede apuntar a otro restaurante).
 *  - Creaciones: se fija `restaurantId` en `data`; si viene otro distinto, es un error.
 *  - Actualizaciones que intenten cambiar `restaurantId`: error.
 *  - Restaurant: solo se puede leer/actualizar el propio; crear o borrar está prohibido.
 *
 * Limitaciones (documentadas en docs/decisiones.md): las escrituras anidadas (`create` dentro de
 * otro `create`) deben incluir `restaurantId` explícitamente, y `$queryRaw` no se filtra.
 */

export const TENANT_MODELS = new Set([
  'User',
  'Device',
  'RefreshToken',
  'PushSubscription',
  'Station',
  'Category',
  'Dish',
  'DiningTable',
  'Order',
  'OrderRound',
  'OrderItem',
  'Customer',
  'CashSession',
  'Bill',
  'Payment',
  'Invoice',
  'CreditNote',
  'TableRequest',
  'DomainEvent',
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
]);

const WHERE_OPERATIONS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'delete',
  'deleteMany',
  'upsert',
]);

const UPDATE_OPERATIONS = new Set(['update', 'updateMany', 'updateManyAndReturn', 'upsert']);

export class TenantViolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TenantViolationError';
  }
}

type Args = Record<string, unknown> | undefined;
type Data = Record<string, unknown>;

function assertNoForeignRestaurant(data: Data | undefined, restaurantId: string, where: string) {
  if (data && 'restaurantId' in data && data.restaurantId !== restaurantId) {
    throw new TenantViolationError(`${where}: restaurantId distinto al del usuario`);
  }
  if (data && 'restaurant' in data) {
    throw new TenantViolationError(`${where}: usa restaurantId, no la relación "restaurant"`);
  }
}

function withRestaurant(data: Data | undefined, restaurantId: string, where: string): Data {
  assertNoForeignRestaurant(data, restaurantId, where);
  return { ...(data ?? {}), restaurantId };
}

export function scopeArgs(
  model: string,
  operation: string,
  args: Args,
  restaurantId: string,
): Record<string, unknown> {
  const a: Record<string, unknown> = { ...(args ?? {}) };

  if (model === 'Restaurant') {
    if (
      !WHERE_OPERATIONS.has(operation) ||
      operation === 'upsert' ||
      operation.startsWith('delete')
    ) {
      throw new TenantViolationError(`Operación no permitida sobre Restaurant: ${operation}`);
    }
    const where = (a.where ?? {}) as Data;
    if ('id' in where && where.id !== restaurantId) {
      throw new TenantViolationError('No se puede acceder a otro restaurante');
    }
    a.where = { ...where, id: restaurantId };
    if (UPDATE_OPERATIONS.has(operation) && a.data && 'id' in (a.data as Data)) {
      throw new TenantViolationError('No se puede cambiar el id del restaurante');
    }
    return a;
  }

  // Las cuentas de la plataforma nunca se leen desde el contexto de un restaurante.
  if (model === 'PlatformAdmin' || model === 'BackupRun' || model === 'Account') {
    throw new TenantViolationError(
      'Los datos de la plataforma no son accesibles desde un restaurante',
    );
  }

  if (!TENANT_MODELS.has(model)) return a;

  if (WHERE_OPERATIONS.has(operation)) {
    a.where = { ...((a.where ?? {}) as Data), restaurantId };
  }

  if (UPDATE_OPERATIONS.has(operation) && operation !== 'upsert') {
    const data = a.data as Data | undefined;
    if (data && 'restaurantId' in data && data.restaurantId !== restaurantId) {
      throw new TenantViolationError(`${model}.${operation}: no se puede mover a otro restaurante`);
    }
  }

  switch (operation) {
    case 'create':
      a.data = withRestaurant(a.data as Data, restaurantId, `${model}.create`);
      break;
    case 'createMany':
    case 'createManyAndReturn': {
      const rows = Array.isArray(a.data) ? (a.data as Data[]) : [a.data as Data];
      a.data = rows.map((row) => withRestaurant(row, restaurantId, `${model}.${operation}`));
      break;
    }
    case 'upsert':
      a.create = withRestaurant(a.create as Data, restaurantId, `${model}.upsert`);
      assertNoForeignRestaurant(a.update as Data, restaurantId, `${model}.upsert`);
      break;
  }

  return a;
}

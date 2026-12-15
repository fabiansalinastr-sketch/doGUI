import { randomBytes } from 'node:crypto';
import { DEFAULT_SETTINGS, DomainEventType, validarRuc, validarTelefonoEc } from '@dogui/shared';
import { Prisma, type PrismaClient } from '@prisma/client';
import { hashSecret, pinLookup } from '../auth/crypto';

/**
 * Alta y baja de restaurantes (tareas de la plataforma, fuera de la API).
 * Se usan desde el comando `restaurante:crear`, el seed y los tests.
 */

export interface NewRestaurantInput {
  /** Nombre comercial: "El Dorado". */
  name: string;
  /** Razón social para los comprobantes (por defecto, el nombre). */
  legalName?: string;
  ruc?: string;
  address?: string;
  phone?: string;
  /** Identificador corto; si no se da, se genera desde el nombre. */
  slug?: string;
  /** RESTAURANTE (por defecto) o TIENDA. */
  businessType?: 'RESTAURANTE' | 'TIENDA';
  owner: {
    name: string;
    email: string;
    /** Si no se da, se genera una contraseña temporal. */
    password?: string;
    /** PIN opcional para entrar rápido en dispositivos vinculados. */
    pin?: string;
  };
}

export interface NewRestaurantResult {
  restaurantId: string;
  slug: string;
  ownerId: string;
  ownerEmail: string;
  /** Solo si se generó: hay que entregarla al dueño (no se guarda en claro). */
  generatedPassword: string | null;
  /** El correo ya tenía cuenta: el local se unió a ella y el dueño entra con su clave de siempre. */
  joinedExistingAccount: boolean;
}

export class ProvisioningError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProvisioningError';
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** "Café Ñaño & Cía." → "cafe-nano-cia" */
export function slugify(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'restaurante'
  );
}

/** Contraseña temporal legible (sin 0/O ni 1/l), 12 caracteres. */
export function temporaryPassword(): string {
  const alphabet = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(12);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

/** Valida y normaliza los datos. Lanza ProvisioningError con un mensaje para el operador. */
export function normalizeInput(input: NewRestaurantInput): NewRestaurantInput {
  const name = input.name?.trim();
  if (!name || name.length < 2) throw new ProvisioningError('Falta el nombre del restaurante.');
  if (name.length > 80) throw new ProvisioningError('El nombre del restaurante es muy largo.');

  const ruc = input.ruc?.replace(/\s/g, '') || undefined;
  if (ruc && !validarRuc(ruc)) {
    throw new ProvisioningError('El RUC no es válido (revisa los 13 dígitos y el verificador).');
  }
  const phone = input.phone?.replace(/[\s-]/g, '') || undefined;
  if (phone && !validarTelefonoEc(phone)) {
    throw new ProvisioningError('El teléfono no es válido (ej.: 0991234567 o 042345678).');
  }
  const slug = input.slug ? slugify(input.slug) : undefined;

  const ownerName = input.owner?.name?.trim();
  if (!ownerName) throw new ProvisioningError('Falta el nombre del dueño.');
  const email = input.owner.email?.trim().toLowerCase();
  if (!email || !EMAIL_RE.test(email))
    throw new ProvisioningError('El correo del dueño no es válido.');
  const password = input.owner.password || undefined;
  if (password && password.length < 8) {
    throw new ProvisioningError('La contraseña debe tener al menos 8 caracteres.');
  }
  const pin = input.owner.pin?.trim() || undefined;
  if (pin && !/^\d{4}$/.test(pin)) throw new ProvisioningError('El PIN debe tener 4 dígitos.');

  return {
    name,
    legalName: input.legalName?.trim() || undefined,
    ruc,
    address: input.address?.trim() || undefined,
    phone,
    slug,
    businessType: input.businessType === 'TIENDA' ? 'TIENDA' : 'RESTAURANTE',
    owner: { name: ownerName, email, password, pin },
  };
}

/**
 * Crea un restaurante VACÍO (sin menú, mesas ni empleados) con su dueño. El dueño entra con su
 * correo y configura todo desde el panel. No toca ningún otro restaurante.
 */
export async function createRestaurant(
  prisma: PrismaClient,
  raw: NewRestaurantInput,
  pepper: string,
): Promise<NewRestaurantResult> {
  const input = normalizeInput(raw);
  const email = input.owner.email;

  // Si el correo ya tiene cuenta, el local nuevo se une a ella (un dueño con varios locales):
  // conserva su contraseña y entra con la misma cuenta.
  const existing = await prisma.account.findUnique({ where: { email }, select: { id: true } });

  // Slug único: el-dorado, el-dorado-2, el-dorado-3…
  const base = input.slug ?? slugify(input.name);
  const taken = new Set(
    (
      await prisma.restaurant.findMany({
        where: { slug: { startsWith: base } },
        select: { slug: true },
      })
    ).map((r) => r.slug),
  );
  if (input.slug && taken.has(base)) {
    throw new ProvisioningError(`Ya existe un restaurante con el identificador «${base}».`);
  }
  let slug = base;
  for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;

  const generatedPassword = existing || input.owner.password ? null : temporaryPassword();
  const passwordHash = existing
    ? null
    : await hashSecret(input.owner.password ?? generatedPassword!);

  try {
    return await prisma.$transaction(async (tx) => {
      const restaurant = await tx.restaurant.create({
        data: {
          slug,
          name: input.name,
          legalName: input.legalName ?? input.name,
          ruc: input.ruc ?? null,
          address: input.address ?? null,
          phone: input.phone ?? null,
          businessType: input.businessType ?? 'RESTAURANTE',
          ...DEFAULT_SETTINGS,
        },
      });
      const accountId =
        existing?.id ??
        (await tx.account.create({ data: { email, passwordHash, name: input.owner.name } })).id;
      const owner = await tx.user.create({
        data: {
          restaurantId: restaurant.id,
          name: input.owner.name,
          role: 'DUENO',
          accountId,
          pinHash: input.owner.pin ? await hashSecret(input.owner.pin) : null,
          pinLookup: input.owner.pin ? pinLookup(pepper, restaurant.id, input.owner.pin) : null,
        },
      });
      await tx.domainEvent.create({
        data: {
          restaurantId: restaurant.id,
          type: DomainEventType.RESTAURANTE_CREADO,
          payload: { slug, ownerId: owner.id },
          actorId: null,
        },
      });
      return {
        restaurantId: restaurant.id,
        slug,
        ownerId: owner.id,
        ownerEmail: email,
        generatedPassword,
        joinedExistingAccount: !!existing,
      };
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      throw new ProvisioningError(
        'El correo o el identificador ya están en uso. Intenta de nuevo.',
      );
    }
    throw e;
  }
}

/** Tablas con restaurantId, de hijas a padres (para borrar sin violar llaves foráneas). */
export const TENANT_TABLES = [
  'subscription_payments',
  'ingredient_movements',
  'kitchen_counts',
  'ingredient_purchases',
  'option_recipe_items',
  'recipe_items',
  'ingredients',
  'electronic_docs',
  'sri_settings',
  'sale_tickets',
  'layaway_requests',
  'layaway_payments',
  'layaway_items',
  'layaways',
  'driver_locations',
  'web_orders',
  'delivery_zones',
  'store_order_items',
  'store_orders',
  'sale_payments',
  'sale_items',
  'sales',
  'stock_movements',
  'product_variants',
  'products',
  'media_files',
  'table_requests',
  'domain_events',
  'credit_notes',
  'invoices',
  'payments',
  'order_items',
  'bills',
  'order_rounds',
  'orders',
  'cash_sessions',
  'customers',
  'dishes',
  'categories',
  'stations',
  'dining_tables',
  'push_subscriptions',
  'refresh_tokens',
  'devices',
  'users',
] as const;

/** Borra por completo los restaurantes indicados y todos sus datos. Los demás no se tocan. */
export async function deleteRestaurants(prisma: PrismaClient, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await prisma.$transaction(
    async (tx) => {
      for (const table of TENANT_TABLES) {
        await tx.$executeRawUnsafe(
          `DELETE FROM "${table}" WHERE "restaurantId" = ANY($1::uuid[])`,
          ids,
        );
      }
      await tx.restaurant.deleteMany({ where: { id: { in: ids } } });
      // Cuentas que se quedaron sin ningún local: ya no sirven para entrar.
      await tx.account.deleteMany({ where: { users: { none: {} } } });
    },
    { timeout: 120_000 },
  );
}

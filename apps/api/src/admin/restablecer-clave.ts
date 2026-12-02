/* eslint-disable no-console */
/**
 * Restablece la contraseña de un DUEÑO de restaurante que la olvidó. Las contraseñas se guardan
 * cifradas (hash) y no se pueden recuperar: se reemplaza por una nueva.
 *
 *   pnpm usuario:clave -- --correo dueno@restaurante.ec            (genera una temporal)
 *   pnpm usuario:clave -- --correo dueno@restaurante.ec --clave "Nueva-Clave-2026"
 *   pnpm docker:usuario:clave -- --correo dueno@restaurante.ec     (dentro de Docker)
 *
 * Cierra las sesiones abiertas de ese dueño (tendrá que entrar con la clave nueva).
 */
import { DomainEventType } from '@dogui/shared';
import { PrismaClient } from '@prisma/client';
import { hashSecret } from '../auth/crypto';
import { ProvisioningError, temporaryPassword } from './restaurants';

export function parseResetArgs(argv: string[]): { email?: string; password?: string } {
  const out: { email?: string; password?: string } = {};
  const map = { correo: 'email', clave: 'password' } as const;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--' || arg === '--si' || arg === '-y') continue;
    const [flag, inline] = arg.replace(/^--/, '').split(/=(.*)/s, 2) as [string, string?];
    const field = map[flag as keyof typeof map];
    if (!arg.startsWith('--') || !field) throw new ProvisioningError(`Opción desconocida: ${arg}`);
    const value = inline ?? argv[++i];
    if (value === undefined) throw new ProvisioningError(`Falta el valor de --${flag}`);
    out[field] = value;
  }
  return out;
}

export interface ResetResult {
  userName: string;
  restaurantName: string;
  email: string;
  generatedPassword: string | null;
  sessionsClosed: number;
}

/**
 * Cambia la contraseña de un dueño (por correo o por id) y cierra sus sesiones abiertas.
 * Lo usan el comando `usuario:clave` y el panel de la plataforma.
 */
export async function resetOwnerPassword(
  prisma: PrismaClient,
  who: { email: string } | { userId: string },
  options: { password?: string; via?: string; adminEmail?: string } = {},
): Promise<ResetResult> {
  const { password } = options;
  if (password !== undefined && password.length < 8) {
    throw new ProvisioningError('La contraseña debe tener al menos 8 caracteres.');
  }
  const where = 'email' in who ? { email: who.email.trim().toLowerCase() } : { id: who.userId };
  if ('email' in who && !where.email) {
    throw new ProvisioningError('Indica el correo del dueño con --correo.');
  }
  const user = await prisma.user.findUnique({
    where,
    include: { restaurant: { select: { name: true } } },
  });
  if (!user) {
    throw new ProvisioningError(
      'email' in who
        ? `No existe ningún usuario con el correo ${where.email}.`
        : 'No se encontró el usuario.',
    );
  }
  if (!user.email) throw new ProvisioningError('Ese usuario no tiene correo para iniciar sesión.');
  if (user.role !== 'DUENO') {
    throw new ProvisioningError('Ese usuario no es dueño (los empleados entran con PIN).');
  }

  const generatedPassword = password ? null : temporaryPassword();
  const passwordHash = await hashSecret(password ?? generatedPassword!);
  const [, revoked] = await prisma.$transaction([
    // Si estaba desactivado, se reactiva: quien restablece la clave quiere que pueda entrar.
    prisma.user.update({ where: { id: user.id }, data: { passwordHash, active: true } }),
    prisma.refreshToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ]);
  await prisma.domainEvent.create({
    data: {
      restaurantId: user.restaurantId,
      type: DomainEventType.CLAVE_RESTABLECIDA,
      payload: {
        userId: user.id,
        via: options.via ?? 'comando',
        ...(options.adminEmail ? { adminEmail: options.adminEmail } : {}),
      },
      actorId: null,
    },
  });
  return {
    userName: user.name,
    restaurantName: user.restaurant.name,
    email: user.email,
    generatedPassword,
    sessionsClosed: revoked.count,
  };
}

async function main(): Promise<void> {
  const args = parseResetArgs(process.argv.slice(2));
  if (!args.email) throw new ProvisioningError('Indica el correo del dueño: --correo dueno@...');
  const prisma = new PrismaClient();
  try {
    const r = await resetOwnerPassword(prisma, { email: args.email }, { password: args.password });
    console.log('\n✔ Contraseña restablecida.\n');
    console.log(`  Dueño:        ${r.userName} (${r.restaurantName})`);
    console.log(`  Correo:       ${r.email}`);
    if (r.generatedPassword) {
      console.log(`  Contraseña temporal: ${r.generatedPassword}`);
      console.log(
        '  (Entrégala al dueño de forma segura; no se vuelve a mostrar. Puede cambiarla en',
      );
      console.log('   Administrar → Usuarios.)');
    } else {
      console.log('  Contraseña:   la que indicaste con --clave');
    }
    if (r.sessionsClosed > 0)
      console.log(
        r.sessionsClosed === 1
          ? '  Se cerró 1 sesión abierta.'
          : `  Se cerraron ${r.sessionsClosed} sesiones abiertas.`,
      );
    console.log('');
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((e: unknown) => {
    console.error(`\n✖ ${e instanceof Error ? e.message : String(e)}\n`);
    process.exitCode = 1;
  });
}

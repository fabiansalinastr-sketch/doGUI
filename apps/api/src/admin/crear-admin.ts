/* eslint-disable no-console */
/**
 * Crea (o restablece) una cuenta de ADMINISTRADOR DE LA PLATAFORMA doGui: quien vende el sistema
 * y entra en /plataforma para ver y gestionar todos los restaurantes.
 *
 *   pnpm plataforma:admin                         (pregunta nombre y correo)
 *   pnpm plataforma:admin -- --nombre "Fabián" --correo yo@dogui.ec [--clave "..."] [--si]
 *   pnpm docker:plataforma:admin                  (lo mismo, dentro de Docker)
 *
 * Si el correo ya existe, se restablece su contraseña. Sin --clave se genera una temporal.
 */
import { createInterface } from 'node:readline/promises';
import { PrismaClient } from '@prisma/client';
import { hashSecret } from '../auth/crypto';
import { ProvisioningError, temporaryPassword } from './restaurants';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface AdminArgs {
  name?: string;
  email?: string;
  password?: string;
  yes: boolean;
}

export function parseAdminArgs(argv: string[]): AdminArgs {
  const out: AdminArgs = { yes: false };
  const map = { nombre: 'name', correo: 'email', clave: 'password' } as const;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--') continue;
    if (arg === '--si' || arg === '-y') {
      out.yes = true;
      continue;
    }
    const [flag, inline] = arg.replace(/^--/, '').split(/=(.*)/s, 2) as [string, string?];
    const field = map[flag as keyof typeof map];
    if (!arg.startsWith('--') || !field) throw new ProvisioningError(`Opción desconocida: ${arg}`);
    const value = inline ?? argv[++i];
    if (value === undefined) throw new ProvisioningError(`Falta el valor de --${flag}`);
    out[field] = value;
  }
  return out;
}

/** Crea o restablece la cuenta. Devuelve la contraseña generada (si no se dio una). */
export async function upsertPlatformAdmin(
  prisma: PrismaClient,
  input: { name: string; email: string; password?: string },
): Promise<{ created: boolean; generatedPassword: string | null }> {
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  if (name.length < 2) throw new ProvisioningError('Escribe tu nombre.');
  if (!EMAIL_RE.test(email)) throw new ProvisioningError('El correo no es válido.');
  if (input.password !== undefined && input.password.length < 10) {
    throw new ProvisioningError(
      'La contraseña de administrador debe tener al menos 10 caracteres.',
    );
  }
  const generatedPassword = input.password ? null : temporaryPassword();
  const passwordHash = await hashSecret(input.password ?? generatedPassword!);
  const existing = await prisma.platformAdmin.findUnique({ where: { email } });
  if (existing) {
    await prisma.platformAdmin.update({ where: { email }, data: { name, passwordHash } });
  } else {
    await prisma.platformAdmin.create({ data: { name, email, passwordHash } });
  }
  return { created: !existing, generatedPassword };
}

async function main(): Promise<void> {
  const args = parseAdminArgs(process.argv.slice(2));
  console.log('\nCuenta de administrador de la plataforma doGui\n');
  if (process.stdin.isTTY && !args.yes) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
      while (!args.name?.trim()) args.name = await rl.question('  Tu nombre: ');
      while (!args.email || !EMAIL_RE.test(args.email.trim())) {
        if (args.email) console.log('    El correo no es válido.');
        args.email = await rl.question('  Tu correo (para entrar en /plataforma): ');
      }
      const ok = (await rl.question(`\n¿Crear la cuenta de ${args.email.trim()}? (s/n): `))
        .trim()
        .toLowerCase();
      if (!['s', 'si', 'sí', 'y'].includes(ok)) {
        console.log('Cancelado. No se creó nada.');
        return;
      }
    } finally {
      rl.close();
    }
  }
  if (!args.name || !args.email) {
    throw new ProvisioningError('Faltan --nombre y --correo.');
  }
  const prisma = new PrismaClient();
  try {
    const r = await upsertPlatformAdmin(prisma, {
      name: args.name,
      email: args.email,
      password: args.password,
    });
    console.log(r.created ? '\n✔ Cuenta creada.' : '\n✔ Contraseña restablecida.');
    console.log(`  Entra en: https://<tu servidor>/plataforma`);
    console.log(`  Correo:   ${args.email.trim().toLowerCase()}`);
    if (r.generatedPassword) {
      console.log(`  Contraseña temporal: ${r.generatedPassword}`);
      console.log(
        '  (Guárdala en un lugar seguro: no se vuelve a mostrar. Para cambiarla, vuelve a',
      );
      console.log('   ejecutar este comando con --clave "tu-nueva-clave".)');
    }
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

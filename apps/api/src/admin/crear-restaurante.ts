/* eslint-disable no-console */
/**
 * Alta de un restaurante nuevo con su dueño (para vender doGui a varios restaurantes).
 * Crea el restaurante VACÍO: el dueño entra con su correo y arma menú, mesas y empleados.
 *
 *   pnpm restaurante:crear                       (pregunta los datos uno por uno)
 *   pnpm restaurante:crear -- --nombre "El Dorado" --dueno "Ana Pérez" --correo ana@eldorado.ec
 *   pnpm docker:restaurante:crear                (lo mismo, dentro de Docker)
 *
 * Opciones: --nombre, --razon-social, --ruc, --direccion, --telefono, --slug,
 *           --dueno, --correo, --clave (si falta se genera una temporal), --pin, --si (no confirmar).
 */
import { createInterface, type Interface } from 'node:readline/promises';
import { PrismaClient } from '@prisma/client';
import {
  createRestaurant,
  type NewRestaurantInput,
  normalizeInput,
  ProvisioningError,
} from './restaurants';

const FLAGS = {
  nombre: 'name',
  'razon-social': 'legalName',
  ruc: 'ruc',
  direccion: 'address',
  telefono: 'phone',
  slug: 'slug',
  dueno: 'ownerName',
  correo: 'email',
  clave: 'password',
  pin: 'pin',
} as const;
type Field = (typeof FLAGS)[keyof typeof FLAGS];

export function parseArgs(argv: string[]): {
  values: Partial<Record<Field, string>>;
  yes: boolean;
} {
  const values: Partial<Record<Field, string>> = {};
  let yes = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--') continue;
    if (arg === '--si' || arg === '-y') {
      yes = true;
      continue;
    }
    const [flag, inline] = arg.replace(/^--/, '').split(/=(.*)/s, 2) as [string, string?];
    const field = FLAGS[flag as keyof typeof FLAGS];
    if (!arg.startsWith('--') || !field) throw new ProvisioningError(`Opción desconocida: ${arg}`);
    const value = inline ?? argv[++i];
    if (value === undefined) throw new ProvisioningError(`Falta el valor de --${flag}`);
    values[field] = value;
  }
  return { values, yes };
}

const QUESTIONS: { field: Field; label: string; required?: boolean }[] = [
  { field: 'name', label: 'Nombre del restaurante', required: true },
  { field: 'legalName', label: 'Razón social (Enter = igual al nombre)' },
  { field: 'ruc', label: 'RUC (Enter para después)' },
  { field: 'address', label: 'Dirección (opcional)' },
  { field: 'phone', label: 'Teléfono (opcional)' },
  { field: 'ownerName', label: 'Nombre del dueño', required: true },
  { field: 'email', label: 'Correo del dueño (para iniciar sesión)', required: true },
  { field: 'pin', label: 'PIN de 4 dígitos del dueño (opcional)' },
];

async function ask(rl: Interface, label: string, required = false): Promise<string> {
  for (;;) {
    const answer = (await rl.question(`  ${label}: `)).trim();
    if (answer || !required) return answer;
    console.log('    Este dato es obligatorio.');
  }
}

function toInput(v: Partial<Record<Field, string>>): NewRestaurantInput {
  return {
    name: v.name ?? '',
    legalName: v.legalName,
    ruc: v.ruc,
    address: v.address,
    phone: v.phone,
    slug: v.slug,
    owner: { name: v.ownerName ?? '', email: v.email ?? '', password: v.password, pin: v.pin },
  };
}

async function main(): Promise<void> {
  const pepper = process.env.AUTH_PIN_PEPPER;
  if (!pepper || pepper.length < 16) {
    throw new ProvisioningError('Falta AUTH_PIN_PEPPER en el entorno (revisa el archivo .env).');
  }
  const { values, yes } = parseArgs(process.argv.slice(2));
  const interactive = process.stdin.isTTY && !yes;

  console.log('\nAlta de restaurante en doGui\n');
  if (interactive) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
      for (const q of QUESTIONS) {
        if (values[q.field] === undefined) {
          // Cada respuesta se valida enseguida, para no perder todo al final.
          for (;;) {
            const answer = await ask(rl, q.label, q.required);
            const problem = answer ? fieldProblem(q.field, answer) : null;
            if (!problem) {
              values[q.field] = answer || undefined;
              break;
            }
            console.log(`    ${problem}`);
          }
        }
      }
      const input = normalizeInput(toInput(values));
      console.log('\nSe creará:');
      console.log(`  Restaurante: ${input.name}${input.ruc ? ` (RUC ${input.ruc})` : ''}`);
      console.log(`  Dueño:       ${input.owner.name} <${input.owner.email}>`);
      const ok = (await rl.question('\n¿Confirmas? (s/n): ')).trim().toLowerCase();
      if (!['s', 'si', 'sí', 'y'].includes(ok)) {
        console.log('Cancelado. No se creó nada.');
        return;
      }
    } finally {
      rl.close();
    }
  }

  const prisma = new PrismaClient();
  try {
    const r = await createRestaurant(prisma, toInput(values), pepper);
    console.log('\n✔ Restaurante creado.\n');
    console.log(`  Identificador: ${r.slug}`);
    console.log(`  Dueño entra con: ${r.ownerEmail}`);
    if (r.joinedExistingAccount) {
      console.log(
        '  (Ese correo ya tenía cuenta: el local se agregó a ella y la clave no cambia.)',
      );
    }
    if (r.generatedPassword) {
      console.log(`  Contraseña temporal: ${r.generatedPassword}`);
      console.log(
        '  (Entrégala al dueño de forma segura; no se vuelve a mostrar. Puede cambiarla en',
      );
      console.log('   Administrar → Usuarios.)');
    }
    console.log('\nPróximos pasos para el dueño:');
    console.log('  1. Iniciar sesión con su correo.');
    console.log('  2. Administrar → Estaciones, Menú, Mesas, Usuarios y Ajustes.');
    console.log(
      '  3. Panel → Dispositivos → vincular la tablet de cocina, los celulares y la caja.\n',
    );
  } finally {
    await prisma.$disconnect();
  }
}

/** Valida una respuesta suelta con las mismas reglas del alta. */
function fieldProblem(field: Field, value: string): string | null {
  const probe = toInput({
    name: 'Restaurante',
    ownerName: 'Dueño',
    email: 'a@b.ec',
    [field]: value,
  });
  try {
    normalizeInput(probe);
    return null;
  } catch (e) {
    if (e instanceof ProvisioningError) return e.message;
    throw e;
  }
}

if (require.main === module) {
  main().catch((e: unknown) => {
    console.error(`\n✖ ${e instanceof Error ? e.message : String(e)}\n`);
    process.exitCode = 1;
  });
}

import { createHmac, randomBytes, scrypt, type ScryptOptions, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';

/**
 * Utilidades criptográficas de autenticación.
 *
 * Contraseñas y PIN se guardan con **scrypt** (incluido en Node): se calcula en el pool de hilos
 * de libuv, así que varios inicios de sesión a la vez (cambio de turno) NO congelan el resto de
 * la API. Antes se usaba bcryptjs (JavaScript puro, en el hilo principal): esos hashes se siguen
 * aceptando y se convierten a scrypt la próxima vez que la persona entra (`needsRehash`).
 *
 * Formato: `scrypt$<N>$<r>$<p>$<sal base64>$<hash base64>`.
 */

const SCRYPT = { N: 16_384, r: 8, p: 1, keyLen: 32 } as const;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;

function scryptAsync(
  plain: string,
  salt: Buffer,
  keyLen: number,
  opts: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(plain, salt, keyLen, opts, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

export async function hashSecret(plain: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(plain, salt, SCRYPT.keyLen, {
    N: SCRYPT.N,
    r: SCRYPT.r,
    p: SCRYPT.p,
    maxmem: SCRYPT_MAXMEM,
  });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifySecret(plain: string, stored: string): Promise<boolean> {
  if (stored.startsWith('$2')) return bcrypt.compare(plain, stored); // hash antiguo (bcrypt)
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltB64, keyB64] = parts as [string, string, string, string, string, string];
  const expected = Buffer.from(keyB64, 'base64');
  const N = Number(n);
  // Parámetros fuera de rango = hash inválido (evita que un valor manipulado agote la memoria).
  if (!(N >= 1024 && N <= 1 << 17) || expected.length === 0) return false;
  const key = await scryptAsync(plain, Buffer.from(saltB64, 'base64'), expected.length, {
    N,
    r: Number(r),
    p: Number(p),
    maxmem: SCRYPT_MAXMEM,
  });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/** ¿Conviene volver a guardar este hash con el formato actual? (tras un ingreso correcto). */
export function needsRehash(stored: string): boolean {
  return !stored.startsWith(`scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$`);
}

/**
 * Valor determinístico para buscar a un usuario por PIN dentro de su restaurante y garantizar
 * unicidad (índice único restaurantId + pinLookup). El pepper vive fuera de la base de datos,
 * así que una copia de la BD no basta para probar los 10 000 PIN posibles.
 */
export function pinLookup(pepper: string, restaurantId: string, pin: string): string {
  return createHmac('sha256', pepper).update(`${restaurantId}:${pin}`).digest('hex');
}

export function isValidPinFormat(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}

import { createHmac } from 'node:crypto';
import bcrypt from 'bcryptjs';

/**
 * Utilidades criptográficas de autenticación. bcryptjs es JavaScript puro: evita compilar
 * módulos nativos en Windows y en la imagen Alpine.
 */

const BCRYPT_ROUNDS = 10;

export function hashSecret(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

export function verifySecret(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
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

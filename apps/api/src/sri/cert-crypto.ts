import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * Cifrado de la firma electrónica en la base de datos (AES-256-GCM). La llave sale de
 * SRI_CERT_KEY: sin ella, un respaldo de la base no sirve para firmar a nombre del negocio.
 */

export class CertKeyMissingError extends Error {
  constructor() {
    super('Falta configurar SRI_CERT_KEY en el servidor.');
  }
}

function key(): Buffer {
  const k = process.env.SRI_CERT_KEY?.trim();
  if (!k || k.length < 32) throw new CertKeyMissingError();
  return createHash('sha256').update(k).digest();
}

export function certKeyConfigured(): boolean {
  const k = process.env.SRI_CERT_KEY?.trim();
  return !!k && k.length >= 32;
}

/** iv (12) + tag (16) + datos. */
export function encrypt(data: Buffer): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]);
}

export function decrypt(blob: Buffer): Buffer {
  const d = createDecipheriv('aes-256-gcm', key(), blob.subarray(0, 12));
  d.setAuthTag(blob.subarray(12, 28));
  return Buffer.concat([d.update(blob.subarray(28)), d.final()]);
}

export const encryptText = (s: string): string =>
  encrypt(Buffer.from(s, 'utf8')).toString('base64');
export const decryptText = (s: string): string =>
  decrypt(Buffer.from(s, 'base64')).toString('utf8');

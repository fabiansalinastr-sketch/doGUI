/**
 * Validación de identificaciones ecuatorianas (cédula, RUC, teléfono).
 *
 * Cédula (10 dígitos): provincia 01–24 o 30 (ecuatorianos en el exterior), tercer dígito 0–5,
 * dígito verificador por módulo 10 con coeficientes 2,1,2,1,2,1,2,1,2.
 *
 * RUC (13 dígitos):
 *  - Persona natural (tercer dígito 0–5): cédula válida + establecimiento ≠ 000.
 *  - Sociedad privada / extranjero (tercer dígito 9): módulo 11 con 4,3,2,7,6,5,4,3,2 sobre los
 *    primeros 9 dígitos; verificador en la posición 10; establecimiento ≠ 000.
 *  - Sector público (tercer dígito 6): módulo 11 con 3,2,7,6,5,4,3,2 sobre los primeros 8;
 *    verificador en la posición 9; establecimiento (4 dígitos) ≠ 0000.
 */

export type RucType = 'NATURAL' | 'PRIVADA' | 'PUBLICA';

const onlyDigits = (s: string, len: number) => new RegExp(`^\\d{${len}}$`).test(s);
const digitsOf = (s: string) => s.split('').map(Number);

function validProvince(code: number): boolean {
  return (code >= 1 && code <= 24) || code === 30;
}

/** Dígito verificador de una cédula a partir de sus primeros 9 dígitos. */
export function cedulaCheckDigit(first9: string): number {
  const d = digitsOf(first9);
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    let p = d[i]! * (i % 2 === 0 ? 2 : 1);
    if (p > 9) p -= 9;
    sum += p;
  }
  return (10 - (sum % 10)) % 10;
}

export function validarCedula(input: string): boolean {
  const s = input.trim();
  if (!onlyDigits(s, 10)) return false;
  if (!validProvince(Number(s.slice(0, 2)))) return false;
  if (Number(s[2]) > 5) return false;
  return cedulaCheckDigit(s.slice(0, 9)) === Number(s[9]);
}

function mod11Check(digits: number[], coefs: number[]): number | null {
  const sum = coefs.reduce((acc, c, i) => acc + c * digits[i]!, 0);
  const r = sum % 11;
  if (r === 0) return 0;
  const check = 11 - r;
  return check === 10 ? null : check;
}

export function tipoRuc(input: string): RucType | null {
  const s = input.trim();
  if (!onlyDigits(s, 13)) return null;
  if (!validProvince(Number(s.slice(0, 2)))) return null;
  const third = Number(s[2]);
  const d = digitsOf(s);

  if (third <= 5) {
    return validarCedula(s.slice(0, 10)) && s.slice(10) !== '000' ? 'NATURAL' : null;
  }
  if (third === 9) {
    const check = mod11Check(d, [4, 3, 2, 7, 6, 5, 4, 3, 2]);
    return check !== null && check === d[9] && s.slice(10) !== '000' ? 'PRIVADA' : null;
  }
  if (third === 6) {
    const check = mod11Check(d, [3, 2, 7, 6, 5, 4, 3, 2]);
    return check !== null && check === d[8] && s.slice(9) !== '0000' ? 'PUBLICA' : null;
  }
  return null;
}

export function validarRuc(input: string): boolean {
  return tipoRuc(input) !== null;
}

/** Celular ecuatoriano (09XXXXXXXX) o fijo con código de provincia (02–07 + 7 dígitos). */
export function validarTelefonoEc(input: string): boolean {
  const s = input.replace(/[\s-]/g, '');
  return /^09\d{8}$/.test(s) || /^0[2-7]\d{7}$/.test(s);
}

/** Identificación del SRI para ventas a consumidor final. */
export const CONSUMIDOR_FINAL_ID = '9999999999999';

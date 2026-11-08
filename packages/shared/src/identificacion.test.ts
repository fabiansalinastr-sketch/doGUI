import { describe, expect, it } from 'vitest';
import {
  cedulaCheckDigit,
  tipoRuc,
  validarCedula,
  validarRuc,
  validarTelefonoEc,
} from './identificacion';

describe('validarCedula', () => {
  it.each(['1710034065', '0926687856', '3050000003'])('acepta %s', (c) => {
    expect(validarCedula(c)).toBe(true);
  });

  it.each([
    ['1710034066', 'dígito verificador incorrecto'],
    ['2510034065', 'provincia 25 no existe'],
    ['0010034065', 'provincia 00'],
    ['1770034065', 'tercer dígito mayor a 5'],
    ['171003406', 'solo 9 dígitos'],
    ['17100340655', '11 dígitos'],
    ['17100340a5', 'contiene letras'],
    ['', 'vacía'],
  ])('rechaza %s (%s)', (c) => {
    expect(validarCedula(c)).toBe(false);
  });

  it('el dígito verificador generado siempre valida', () => {
    for (let i = 0; i < 200; i++) {
      const prov = String(1 + (i % 24)).padStart(2, '0');
      const first9 = `${prov}${i % 6}${String(i * 7919)
        .padStart(6, '0')
        .slice(-6)}`;
      expect(validarCedula(`${first9}${cedulaCheckDigit(first9)}`)).toBe(true);
    }
  });
});

describe('validarRuc', () => {
  it('persona natural: cédula + 001', () => {
    expect(tipoRuc('1710034065001')).toBe('NATURAL');
  });

  it('sociedad privada (módulo 11)', () => {
    expect(tipoRuc('1790011674001')).toBe('PRIVADA');
  });

  it('sector público', () => {
    expect(tipoRuc('1760001550001')).toBe('PUBLICA');
  });

  it.each([
    ['1710034065000', 'establecimiento 000'],
    ['1710034066001', 'cédula base inválida'],
    ['1790011675001', 'verificador de sociedad incorrecto'],
    ['1760001560001', 'verificador público incorrecto'],
    ['1760001550000', 'establecimiento público 0000'],
    ['1780011674001', 'tercer dígito 8 no existe'],
    ['179001167400', '12 dígitos'],
  ])('rechaza %s (%s)', (r) => {
    expect(validarRuc(r)).toBe(false);
  });
});

describe('validarTelefonoEc', () => {
  it.each(['0991234567', '099 123 4567', '022345678'])('acepta %s', (t) => {
    expect(validarTelefonoEc(t)).toBe(true);
  });
  it.each(['991234567', '0891234567', '+593991234567', '0123456789'])('rechaza %s', (t) => {
    expect(validarTelefonoEc(t)).toBe(false);
  });
});

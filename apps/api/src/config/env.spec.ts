import { validateEnv } from './env';

const base = {
  DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/db',
  AUTH_PIN_PEPPER: 'a'.repeat(32),
  JWT_ACCESS_SECRET: 'b'.repeat(48),
};

describe('validateEnv · claves de ejemplo', () => {
  it('en producción solo avisa si el pepper de los PIN es el de ejemplo (cambiarlo invalida los PIN)', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(() =>
      validateEnv({
        ...base,
        NODE_ENV: 'production',
        AUTH_PIN_PEPPER: 'dev-pepper-cambia-esto-en-produccion',
      }),
    ).not.toThrow();
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/AUTH_PIN_PEPPER/));
    warn.mockRestore();
  });

  it('en producción rechaza el secreto JWT de ejemplo', () => {
    expect(() =>
      validateEnv({
        ...base,
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: 'dev-jwt-secret-cambia-esto-en-produccion-0123456789',
      }),
    ).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('en producción acepta claves únicas', () => {
    expect(() => validateEnv({ ...base, NODE_ENV: 'production' })).not.toThrow();
  });

  it('en desarrollo y pruebas permite las claves de ejemplo', () => {
    expect(() =>
      validateEnv({
        ...base,
        NODE_ENV: 'development',
        AUTH_PIN_PEPPER: 'dev-pepper-cambia-esto-en-produccion',
      }),
    ).not.toThrow();
  });
});

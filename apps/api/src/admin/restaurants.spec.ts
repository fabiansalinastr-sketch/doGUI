import { parseArgs } from './crear-restaurante';
import { normalizeInput, ProvisioningError, slugify, temporaryPassword } from './restaurants';

const base = { name: 'El Dorado', owner: { name: 'Ana Pérez', email: 'Ana@ElDorado.EC ' } };

describe('alta de restaurante: validación', () => {
  it('normaliza correo, RUC y teléfono', () => {
    const r = normalizeInput({ ...base, ruc: '0991234578 001', phone: '099-123-4567' });
    expect(r.owner.email).toBe('ana@eldorado.ec');
    expect(r.ruc).toBe('0991234578001');
    expect(r.phone).toBe('0991234567');
  });

  it.each([
    [{ ...base, name: ' ' }, /nombre del restaurante/],
    [{ ...base, ruc: '0991234579001' }, /RUC/],
    [{ ...base, phone: '12345' }, /teléfono/],
    [{ ...base, owner: { ...base.owner, email: 'ana' } }, /correo/],
    [{ ...base, owner: { ...base.owner, password: 'corta' } }, /8 caracteres/],
    [{ ...base, owner: { ...base.owner, pin: '12a4' } }, /4 dígitos/],
    [{ ...base, owner: { ...base.owner, name: '' } }, /nombre del dueño/],
  ])('rechaza datos inválidos (%#)', (input, msg) => {
    expect(() => normalizeInput(input)).toThrow(ProvisioningError);
    expect(() => normalizeInput(input)).toThrow(msg);
  });

  it('genera identificadores legibles', () => {
    expect(slugify('Café Ñaño & Cía.')).toBe('cafe-nano-cia');
    expect(slugify('***')).toBe('restaurante');
  });

  it('contraseña temporal de 12 caracteres sin letras confusas', () => {
    const p = temporaryPassword();
    expect(p).toMatch(/^[a-km-zA-HJ-NP-Z2-9]{12}$/);
    expect(temporaryPassword()).not.toBe(p);
  });
});

describe('alta de restaurante: opciones del comando', () => {
  it('lee opciones con espacio o con =', () => {
    expect(parseArgs(['--', '--nombre', 'El Dorado', '--correo=ana@eldorado.ec', '--si'])).toEqual({
      values: { name: 'El Dorado', email: 'ana@eldorado.ec' },
      yes: true,
    });
  });

  it('rechaza opciones desconocidas o sin valor', () => {
    expect(() => parseArgs(['--nombr', 'x'])).toThrow(/desconocida/);
    expect(() => parseArgs(['--nombre'])).toThrow(/Falta el valor/);
  });
});

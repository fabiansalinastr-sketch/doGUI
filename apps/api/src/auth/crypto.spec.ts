import bcrypt from 'bcryptjs';
import { hashSecret, needsRehash, verifySecret } from './crypto';

describe('hash de contraseñas y PIN (scrypt)', () => {
  it('verifica la clave correcta y rechaza otra', async () => {
    const h = await hashSecret('ClaveSegura2026');
    expect(h).toMatch(/^scrypt\$16384\$8\$1\$/);
    expect(await verifySecret('ClaveSegura2026', h)).toBe(true);
    expect(await verifySecret('ClaveSegura2027', h)).toBe(false);
    expect(needsRehash(h)).toBe(false);
  });

  it('dos hashes de la misma clave son distintos (sal aleatoria)', async () => {
    expect(await hashSecret('1234')).not.toBe(await hashSecret('1234'));
  });

  it('acepta los hashes antiguos de bcrypt y pide actualizarlos', async () => {
    const legacy = await bcrypt.hash('Dogui2026!', 4);
    expect(await verifySecret('Dogui2026!', legacy)).toBe(true);
    expect(await verifySecret('otra', legacy)).toBe(false);
    expect(needsRehash(legacy)).toBe(true);
  });

  it('rechaza hashes mal formados o manipulados sin lanzar errores', async () => {
    for (const bad of [
      '',
      'abc',
      'scrypt$1$8$1$AAAA$AAAA',
      'scrypt$999999999$8$1$AAAA$AAAA',
      'scrypt$16384$8$1$AAAA$',
    ]) {
      await expect(verifySecret('x', bad)).resolves.toBe(false);
    }
  });

  it('no bloquea el hilo principal: varias verificaciones a la vez terminan en paralelo', async () => {
    const h = await hashSecret('PIN-1234');
    let ticks = 0;
    const timer = setInterval(() => ticks++, 5);
    await Promise.all(Array.from({ length: 8 }, () => verifySecret('PIN-1234', h)));
    clearInterval(timer);
    // Si el cálculo bloqueara el hilo, el temporizador no avanzaría mientras tanto.
    expect(ticks).toBeGreaterThan(0);
  });
});

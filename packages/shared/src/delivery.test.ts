import { describe, expect, it } from 'vitest';
import { deliveryFee, deliveryMissingCents, firstName, mapsUrl } from './delivery';

describe('delivery', () => {
  it('cobra la zona salvo que la compra llegue al envío gratis', () => {
    expect(deliveryFee(2000, 350, null)).toBe(350);
    expect(deliveryFee(2000, 350, 5000)).toBe(350);
    expect(deliveryFee(5000, 350, 5000)).toBe(0);
    expect(deliveryFee(9000, 350, 0)).toBe(350);
  });

  it('dice cuánto falta para el mínimo', () => {
    expect(deliveryMissingCents(1000, 1500)).toBe(500);
    expect(deliveryMissingCents(2000, 1500)).toBe(0);
    expect(deliveryMissingCents(10, 0)).toBe(0);
  });

  it('arma el enlace del mapa y el primer nombre', () => {
    expect(mapsUrl('Av. 9 de Octubre & Boyacá')).toBe(
      'https://www.google.com/maps/search/?api=1&query=Av.%209%20de%20Octubre%20%26%20Boyac%C3%A1',
    );
    expect(firstName('  Carlos  Mena ')).toBe('Carlos');
  });
});

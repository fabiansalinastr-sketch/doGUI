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

describe('ubicación', () => {
  it('valida puntos y calcula distancias', async () => {
    const { validPoint, distanceMeters, directionsUrl } = await import('./delivery');
    expect(validPoint(-2.17, -79.92)).toBe(true);
    expect(validPoint(0, 0)).toBe(false);
    expect(validPoint(91, 0)).toBe(false);
    expect(validPoint('1', 2)).toBe(false);
    // Guayaquil → Quito ≈ 270 km en línea recta.
    const d = distanceMeters({ lat: -2.17, lng: -79.92 }, { lat: -0.18, lng: -78.47 });
    expect(Math.round(d / 1000)).toBeGreaterThan(260);
    expect(Math.round(d / 1000)).toBeLessThan(280);
    expect(directionsUrl({ lat: -2.1, lng: -79.9 }, 'x')).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=-2.1,-79.9',
    );
  });
});

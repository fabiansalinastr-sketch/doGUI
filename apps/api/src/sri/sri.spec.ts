import { DOMParser } from '@xmldom/xmldom';
import { SignedXml } from 'xml-crypto';
import {
  claveAcceso,
  detalles,
  facturaXml,
  mod11,
  notaCreditoXml,
  unitario,
  type DatosFactura,
} from './comprobantes';
import { firmarXml, leerP12 } from './firma';
import { p12DePrueba } from './test-p12';

const emisor = {
  ruc: '1790012345001',
  razonSocial: 'MIRYAM PÉREZ & HIJOS',
  nombreComercial: 'La Sazón',
  dirMatriz: 'Av. Amazonas N1-23',
  dirEstablecimiento: 'Av. Amazonas N1-23',
  estab: '001',
  ptoEmi: '002',
  obligadoContabilidad: false,
  contribuyenteEspecial: null,
  regimen: 'RIMPE_EMPRENDEDOR' as const,
};

function factura(): DatosFactura {
  return {
    ambiente: 'PRUEBAS',
    claveAcceso: claveAcceso({
      fecha: new Date('2026-11-24T15:00:00Z'),
      timeZone: 'America/Guayaquil',
      codDoc: '01',
      ruc: emisor.ruc,
      ambiente: 'PRUEBAS',
      estab: '001',
      ptoEmi: '002',
      secuencial: 123,
      codigoNumerico: '12345678',
    }),
    secuencial: 123,
    fechaEmision: new Date('2026-11-24T15:00:00Z'),
    timeZone: 'America/Guayaquil',
    emisor,
    comprador: {
      tipo: '05',
      identificacion: '1710034065',
      razonSocial: 'Ana <Mora>',
      email: 'ana@example.com',
    },
    // Precios con IVA 15 %: 2 × 3.45 + 1 × 2.30 = 9.20; 0 %: 1.00. Descuento 1.00.
    lineas: [
      { codigo: 'P1', descripcion: 'Seco de pollo', cantidad: 2, brutoCents: 690, ivaRateBp: 1500 },
      { codigo: 'P2', descripcion: 'Jugo', cantidad: 1, brutoCents: 230, ivaRateBp: 1500 },
      { codigo: 'P3', descripcion: 'Agua', cantidad: 1, brutoCents: 100, ivaRateBp: 0 },
    ],
    tarifas: [
      { ivaRateBp: 1500, grossCents: 920, baseCents: 721, ivaCents: 108 },
      { ivaRateBp: 0, grossCents: 100, baseCents: 91, ivaCents: 0 },
    ],
    pricesIncludeIva: true,
    propinaCents: 81,
    totalCents: 721 + 108 + 91 + 81,
    pagos: [{ formaPago: '01', totalCents: 1001 }],
  };
}

describe('SRI: clave de acceso y comprobantes', () => {
  it('módulo 11 y clave de 49 dígitos', () => {
    // Ejemplo de la ficha técnica: 41261533 → 6.
    expect(mod11('41261533')).toBe(6);
    const k = factura().claveAcceso;
    expect(k).toHaveLength(49);
    expect(
      k.startsWith(
        '24112026' + '01' + emisor.ruc + '1' + '001002' + '000000123' + '12345678' + '1',
      ),
    ).toBe(true);
    expect(Number(k[48])).toBe(mod11(k.slice(0, 48)));
  });

  it('las líneas cuadran exactamente con el desglose', () => {
    const f = factura();
    const d = detalles(f.lineas, f.tarifas, true);
    const r15 = d.filter((x) => x.linea.ivaRateBp === 1500);
    expect(r15.reduce((a, x) => a + x.baseCents, 0)).toBe(721);
    expect(r15.reduce((a, x) => a + x.ivaCents, 0)).toBe(108);
    for (const x of d) expect(x.brutoSinIvaCents - x.descuentoCents).toBe(x.baseCents);
    expect(unitario(600, 2)).toBe('3.000000');
    expect(unitario(100, 3)).toBe('0.333333');
  });

  it('factura y nota de crédito con los campos del SRI', () => {
    const xml = facturaXml(factura());
    expect(xml.startsWith('<factura id="comprobante" version="1.1.0"><infoTributaria>')).toBe(true);
    expect(xml).toContain('<razonSocial>MIRYAM PÉREZ &amp; HIJOS</razonSocial>');
    expect(xml).toContain('<contribuyenteRimpe>CONTRIBUYENTE RÉGIMEN RIMPE</contribuyenteRimpe>');
    expect(xml).toContain('<razonSocialComprador>Ana &lt;Mora&gt;</razonSocialComprador>');
    expect(xml).toContain('<propina>0.81</propina><importeTotal>10.01</importeTotal>');
    expect(xml).toContain('<totalSinImpuestos>8.12</totalSinImpuestos>');
    expect(xml).toContain('<campoAdicional nombre="Email">ana@example.com</campoAdicional>');
    expect(xml).not.toMatch(/\/>/);
    expect(() => facturaXml({ ...factura(), totalCents: 1 })).toThrow();

    const nc = notaCreditoXml({
      ...factura(),
      numDocModificado: '001-002-000000123',
      fechaDocSustento: new Date('2026-11-24T15:00:00Z'),
      motivo: 'Cliente devolvió',
    });
    expect(nc).toContain(
      '<codDocModificado>01</codDocModificado><numDocModificado>001-002-000000123',
    );
    expect(nc).toContain('<valorModificacion>9.20</valorModificacion>');
  });

  it('firma XAdES-BES que verifica una librería independiente', () => {
    const p12 = p12DePrueba();
    expect(() => leerP12(p12, 'otra')).toThrow(/contraseña/);
    const f = leerP12(p12, 'clave-prueba');
    expect(f.subject).toBe('PRUEBA DOGUI');
    expect(f.serialDecimal).toBe(String(0x0a1b2c3d));
    const signed = firmarXml(facturaXml(factura()), f);
    expect(signed.startsWith('<?xml version="1.0" encoding="UTF-8"?><factura')).toBe(true);

    const doc = new DOMParser().parseFromString(signed, 'text/xml');
    const sigNode = doc.getElementsByTagNameNS(
      'http://www.w3.org/2000/09/xmldsig#',
      'Signature',
    )[0];
    const certPem = `-----BEGIN CERTIFICATE-----\n${f.certB64}\n-----END CERTIFICATE-----`;
    const sig = new SignedXml({ publicCert: certPem });
    sig.loadSignature(String(sigNode));
    const ok = sig.checkSignature(signed);
    expect(ok).toBe(true);

    // Cambiar un valor rompe la firma.
    const tampered = signed.replace('<importeTotal>10.01', '<importeTotal>1.01');
    const sig2 = new SignedXml({ publicCert: certPem });
    sig2.loadSignature(String(sigNode));
    let tamperedOk = true;
    try {
      tamperedOk = sig2.checkSignature(tampered);
    } catch {
      tamperedOk = false;
    }
    expect(tamperedOk).toBe(false);
  });

  it('no firma con un certificado caducado', () => {
    const f = leerP12(p12DePrueba('x', 1), 'x');
    expect(() =>
      firmarXml('<factura id="comprobante"></factura>', f, new Date(Date.now() + 5 * 86400_000)),
    ).toThrow(/caducada/);
  });
});

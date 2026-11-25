import forge from 'node-forge';

/** .p12 de prueba (autofirmado) para firmar sin una firma real. */
export function p12DePrueba(password = 'clave-prueba', days = 365): Buffer {
  const keys = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '0a1b2c3d';
  cert.validity.notBefore = new Date(Date.now() - 86400_000);
  cert.validity.notAfter = new Date(Date.now() + days * 86400_000);
  const attrs = [
    { name: 'commonName', value: 'PRUEBA DOGUI' },
    { name: 'countryName', value: 'EC' },
    { name: 'organizationName', value: 'Pruebas & Cía' },
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], password, {
    algorithm: '3des',
  });
  return Buffer.from(forge.asn1.toDer(asn1).getBytes(), 'binary');
}

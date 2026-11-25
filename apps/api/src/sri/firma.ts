import { createHash, createSign, randomInt } from 'node:crypto';
import forge from 'node-forge';
import { el, elNs, tx } from './xml';

/**
 * Firma XAdES-BES (enveloped, RSA-SHA1), como la exige el SRI. Los resúmenes se calculan sobre
 * el texto canónico: cada parte firmada se genera ya en C14N y, para resumirla aparte, se le
 * agregan las declaraciones de espacio de nombres que hereda de <ds:Signature>.
 */

const DS = 'http://www.w3.org/2000/09/xmldsig#';
const ETSI = 'http://uri.etsi.org/01903/v1.3.2#';
const NS = { ds: DS, etsi: ETSI };
const C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';
const SHA1 = 'http://www.w3.org/2000/09/xmldsig#sha1';

export class FirmaError extends Error {}

export interface Firma {
  privateKeyPem: string;
  /** Certificado en DER, base64. */
  certB64: string;
  certSha1B64: string;
  issuerName: string;
  serialDecimal: string;
  modulusB64: string;
  exponentB64: string;
  subject: string;
  notBefore: Date;
  notAfter: Date;
}

const sha1b64 = (data: string | Buffer) => createHash('sha1').update(data).digest('base64');

function bigToB64(n: forge.jsbn.BigInteger): string {
  let hex = n.toString(16);
  if (hex.length % 2) hex = '0' + hex;
  return Buffer.from(hex, 'hex').toString('base64');
}

function dn(attrs: forge.pki.CertificateField[]): string {
  return attrs
    .map((a) => `${a.shortName ?? a.type}=${String(a.value)}`)
    .reverse()
    .join(',');
}

/** Lee el .p12 y elige el certificado de firma (el que corresponde a la llave privada). */
export function leerP12(p12: Buffer, password: string): Firma {
  let parsed: forge.pkcs12.Pkcs12Pfx;
  try {
    const asn1 = forge.asn1.fromDer(forge.util.createBuffer(p12.toString('binary')));
    parsed = forge.pkcs12.pkcs12FromAsn1(asn1, false, password);
  } catch (e) {
    const msg = e instanceof Error ? e.message : '';
    if (/mac|password|invalid/i.test(msg)) {
      throw new FirmaError('La contraseña de la firma no es correcta.');
    }
    throw new FirmaError('No se pudo leer el archivo de la firma (.p12).');
  }
  const bags = (oid: string | undefined): forge.pkcs12.Bag[] =>
    oid ? (parsed.getBags({ bagType: oid })[oid] ?? []) : [];
  const oids = forge.pki.oids;
  const keys = [...bags(oids.pkcs8ShroudedKeyBag), ...bags(oids.keyBag)]
    .map((b) => b.key as forge.pki.rsa.PrivateKey | undefined)
    .filter((k): k is forge.pki.rsa.PrivateKey => !!k);
  const certs = bags(oids.certBag)
    .map((b) => b.cert)
    .filter((c): c is forge.pki.Certificate => !!c);
  if (keys.length === 0 || certs.length === 0) {
    throw new FirmaError('El archivo no contiene una firma electrónica válida.');
  }
  for (const key of keys) {
    const cert = certs.find((c) => {
      const pub = c.publicKey as forge.pki.rsa.PublicKey;
      return pub.n && pub.n.equals(key.n);
    });
    if (!cert) continue;
    const der = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();
    const derBuf = Buffer.from(der, 'binary');
    const pub = cert.publicKey as forge.pki.rsa.PublicKey;
    const cn = cert.subject.getField('CN') as { value?: string } | null;
    return {
      privateKeyPem: forge.pki.privateKeyToPem(key),
      certB64: derBuf.toString('base64'),
      certSha1B64: sha1b64(derBuf),
      issuerName: dn(cert.issuer.attributes),
      serialDecimal: BigInt('0x' + (cert.serialNumber || '0')).toString(10),
      modulusB64: bigToB64(pub.n),
      exponentB64: bigToB64(pub.e),
      subject: cn?.value ? String(cn.value) : dn(cert.subject.attributes),
      notBefore: cert.validity.notBefore,
      notAfter: cert.validity.notAfter,
    };
  }
  throw new FirmaError('El archivo no contiene una firma electrónica válida.');
}

/** Hora con el desfase de Ecuador (el SRI no acepta la «Z»). */
function signingTime(d: Date): string {
  const local = new Date(d.getTime() - 5 * 3600_000);
  return local.toISOString().replace(/\.\d{3}Z$/, '-05:00');
}

/** Firma un comprobante (XML canónico cuya raíz tiene id="comprobante"). */
export function firmarXml(comprobante: string, f: Firma, now = new Date()): string {
  if (now > f.notAfter) throw new FirmaError('La firma electrónica está caducada.');
  const n = String(randomInt(100_000, 999_999));
  const sigId = `Signature${n}`;
  const spId = `${sigId}-SignedProperties${n}`;
  const certId = `Certificate${n}`;
  const refId = `Reference-ID-${n}`;

  const digestDoc = sha1b64(Buffer.from(comprobante, 'utf8'));

  const signedPropsInner = (ns: typeof NS | null) =>
    elNs(
      'etsi:SignedProperties',
      ns,
      { Id: spId },
      el(
        'etsi:SignedSignatureProperties',
        null,
        tx('etsi:SigningTime', signingTime(now)),
        el(
          'etsi:SigningCertificate',
          null,
          el(
            'etsi:Cert',
            null,
            el(
              'etsi:CertDigest',
              null,
              el('ds:DigestMethod', { Algorithm: SHA1 }),
              tx('ds:DigestValue', f.certSha1B64),
            ),
            el(
              'etsi:IssuerSerial',
              null,
              tx('ds:X509IssuerName', f.issuerName),
              tx('ds:X509SerialNumber', f.serialDecimal),
            ),
          ),
        ),
      ),
      el(
        'etsi:SignedDataObjectProperties',
        null,
        el(
          'etsi:DataObjectFormat',
          { ObjectReference: `#${refId}` },
          tx('etsi:Description', 'contenido comprobante'),
          tx('etsi:MimeType', 'text/xml'),
        ),
      ),
    );

  const keyInfo = (ns: typeof NS | null) =>
    elNs(
      'ds:KeyInfo',
      ns,
      { Id: certId },
      el('ds:X509Data', null, tx('ds:X509Certificate', f.certB64)),
      el(
        'ds:KeyValue',
        null,
        el(
          'ds:RSAKeyValue',
          null,
          tx('ds:Modulus', f.modulusB64),
          tx('ds:Exponent', f.exponentB64),
        ),
      ),
    );

  const signedInfo = (ns: typeof NS | null) =>
    elNs(
      'ds:SignedInfo',
      ns,
      { Id: `Signature-SignedInfo${n}` },
      el('ds:CanonicalizationMethod', { Algorithm: C14N }),
      el('ds:SignatureMethod', { Algorithm: 'http://www.w3.org/2000/09/xmldsig#rsa-sha1' }),
      el(
        'ds:Reference',
        {
          Id: `SignedPropertiesID${n}`,
          Type: 'http://uri.etsi.org/01903#SignedProperties',
          URI: `#${spId}`,
        },
        el('ds:DigestMethod', { Algorithm: SHA1 }),
        tx('ds:DigestValue', sha1b64(Buffer.from(signedPropsInner(NS), 'utf8'))),
      ),
      el(
        'ds:Reference',
        { URI: `#${certId}` },
        el('ds:DigestMethod', { Algorithm: SHA1 }),
        tx('ds:DigestValue', sha1b64(Buffer.from(keyInfo(NS), 'utf8'))),
      ),
      el(
        'ds:Reference',
        { Id: refId, URI: '#comprobante' },
        el(
          'ds:Transforms',
          null,
          el('ds:Transform', {
            Algorithm: 'http://www.w3.org/2000/09/xmldsig#enveloped-signature',
          }),
        ),
        el('ds:DigestMethod', { Algorithm: SHA1 }),
        tx('ds:DigestValue', digestDoc),
      ),
    );

  const signatureValue = createSign('RSA-SHA1')
    .update(signedInfo(NS), 'utf8')
    .sign(f.privateKeyPem, 'base64');

  const signature = elNs(
    'ds:Signature',
    NS,
    { Id: sigId },
    signedInfo(null),
    el('ds:SignatureValue', { Id: `SignatureValue${n}` }, signatureValue),
    keyInfo(null),
    el(
      'ds:Object',
      { Id: `${sigId}-Object${n}` },
      el('etsi:QualifyingProperties', { Target: `#${sigId}` }, signedPropsInner(null)),
    ),
  );

  // La firma va como último hijo de la raíz, sin espacios alrededor (enveloped).
  const close = comprobante.lastIndexOf('</');
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    comprobante.slice(0, close) +
    signature +
    comprobante.slice(close)
  );
}

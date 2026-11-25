import { type ElectronicInfoDto } from '@dogui/shared';

/**
 * Encabezado del comprobante impreso: con facturación electrónica es el RIDE (factura, ambiente,
 * clave de acceso y autorización); sin ella, el comprobante simulado de siempre.
 */
export function ElectronicHeader({
  number,
  electronic,
}: {
  number: string;
  electronic: ElectronicInfoDto | null;
}) {
  if (!electronic) {
    return (
      <>
        <p className="text-center font-bold">COMPROBANTE DE VENTA</p>
        <p className="text-center">N.º {number}</p>
        <p className="text-center text-[10px]">
          Documento sin validez tributaria (facturación simulada)
        </p>
      </>
    );
  }
  const e = electronic;
  const authorized = e.status === 'AUTORIZADO';
  return (
    <>
      <p className="text-center font-bold">FACTURA</p>
      <p className="text-center">N.º {number}</p>
      <p className="text-center">
        AMBIENTE: {e.environment === 'PRUEBAS' ? 'PRUEBAS' : 'PRODUCCIÓN'} · EMISIÓN: NORMAL
      </p>
      {e.environment === 'PRUEBAS' && (
        <p className="text-center text-[10px]">Sin validez tributaria (ambiente de pruebas)</p>
      )}
      <p className="mt-1">{authorized ? 'NÚMERO DE AUTORIZACIÓN' : 'CLAVE DE ACCESO'}:</p>
      <p className="break-all text-[10px]">{e.authorizationNumber ?? e.accessKey}</p>
      {authorized && e.authorizedAt && (
        <p className="text-[10px]">
          Autorizada: {new Date(e.authorizedAt).toLocaleString('es-EC')}
        </p>
      )}
      {!authorized && (
        <p className="text-[10px]">
          Autorización del SRI en trámite. Consulta tu factura con la clave de acceso en
          srienlinea.sri.gob.ec.
        </p>
      )}
    </>
  );
}

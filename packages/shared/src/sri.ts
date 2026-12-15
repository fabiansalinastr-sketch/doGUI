/** Facturación electrónica directa con el SRI. */

export const SRI_ENVIRONMENTS = ['APAGADO', 'PRUEBAS', 'PRODUCCION'] as const;
export type SriEnvironment = (typeof SRI_ENVIRONMENTS)[number];

/** PENDIENTE y RECIBIDA se resuelven solos; los demás son finales (o esperan una corrección). */
export type ElectronicDocStatus =
  'PENDIENTE' | 'RECIBIDA' | 'AUTORIZADO' | 'DEVUELTA' | 'NO_AUTORIZADO' | 'ERROR';

export const ELECTRONIC_STATUS_LABEL: Record<ElectronicDocStatus, string> = {
  PENDIENTE: 'Por enviar',
  RECIBIDA: 'En el SRI',
  AUTORIZADO: 'Autorizado',
  DEVUELTA: 'Devuelto por el SRI',
  NO_AUTORIZADO: 'No autorizado',
  ERROR: 'Con error',
};

export interface SriMessageDto {
  identificador?: string;
  mensaje: string;
  informacionAdicional?: string;
  tipo?: string;
}

export interface SriSettingsDto {
  environment: SriEnvironment;
  cert: {
    subject: string;
    issuer: string | null;
    validFrom: string | null;
    expiresAt: string | null;
  } | null;
  /** Datos del negocio que faltan para emitir (RUC, razón social, dirección). */
  missing: string[];
  /** El servidor tiene la clave para guardar firmas. */
  keyConfigured: boolean;
  /** El servidor puede enviar los comprobantes por correo (Brevo). */
  mailConfigured: boolean;
  /** Comprobantes con problemas (devueltos, no autorizados o con error). */
  problems: number;
  /** Serie de los comprobantes de este local (la que asignó el SRI) y los próximos números. */
  series: SriSeriesDto;
}

export interface SriSeriesDto {
  /** Establecimiento, 3 dígitos (001 = matriz, 002 = primera sucursal…). */
  establishment: string;
  /** Punto de emisión, 3 dígitos (001 = primera caja). */
  emissionPoint: string;
  nextInvoice: number;
  nextCreditNote: number;
}

export interface SriCertificateRequest {
  /** Archivo .p12 en base64. */
  p12Base64: string;
  password: string;
}

export interface ElectronicDocDto {
  id: string;
  kind: 'FACTURA' | 'NOTA_CREDITO';
  number: string;
  accessKey: string;
  environment: 'PRUEBAS' | 'PRODUCCION';
  status: ElectronicDocStatus;
  messages: SriMessageDto[];
  authorizationNumber: string | null;
  authorizedAt: string | null;
  issuedAt: string;
  attempts: number;
  /** Correo al cliente: cuándo y a quién se envió, o el último error. */
  emailedAt: string | null;
  emailTo: string | null;
  emailError: string | null;
  customerName: string | null;
  totalCents: number | null;
}

/** Resumen que se muestra en el comprobante impreso (RIDE). */
export interface ElectronicInfoDto {
  accessKey: string;
  environment: 'PRUEBAS' | 'PRODUCCION';
  status: ElectronicDocStatus;
  authorizationNumber: string | null;
  authorizedAt: string | null;
}

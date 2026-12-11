import { plainToInstance, Transform } from 'class-transformer';
import { IsIn, IsInt, IsString, Matches, Max, Min, MinLength, validateSync } from 'class-validator';

export class Env {
  @IsIn(['development', 'test', 'production'])
  NODE_ENV: 'development' | 'test' | 'production' = 'development';

  @Transform(({ value }) => (value === undefined || value === '' ? 3000 : Number(value)))
  @IsInt()
  @Min(1)
  @Max(65535)
  API_PORT = 3000;

  @IsString()
  @Matches(/^postgres(ql)?:\/\//, { message: 'debe ser una URL postgresql://' })
  DATABASE_URL = '';

  /** Secreto para el HMAC de búsqueda de PIN. Si cambia, hay que volver a asignar los PIN. */
  @IsString()
  @MinLength(16, { message: 'debe tener al menos 16 caracteres' })
  AUTH_PIN_PEPPER = '';

  @IsString()
  @MinLength(32, { message: 'debe tener al menos 32 caracteres' })
  JWT_ACCESS_SECRET = '';

  /** Duración del token de acceso (segundos). */
  @Transform(({ value }) => (value === undefined || value === '' ? 900 : Number(value)))
  @IsInt()
  @Min(60)
  ACCESS_TOKEN_TTL_SECONDS = 900;

  /** Sesión por PIN (dispositivo compartido): un turno. */
  @Transform(({ value }) => (value === undefined || value === '' ? 16 : Number(value)))
  @IsInt()
  @Min(1)
  PIN_SESSION_HOURS = 16;

  /** Sesión del dueño con correo y contraseña. */
  @Transform(({ value }) => (value === undefined || value === '' ? 30 : Number(value)))
  @IsInt()
  @Min(1)
  PASSWORD_SESSION_DAYS = 30;

  @Transform(({ value }) =>
    typeof value === 'string'
      ? value
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : (value ?? ['http://localhost:5173']),
  )
  @IsString({ each: true })
  CORS_ORIGINS: string[] = ['http://localhost:5173'];

  /** Dirección con la que los celulares abren doGui (https://<IP>), para los QR de las mesas. */
  @Transform(({ value }) => (typeof value === 'string' && value.trim() ? value.trim() : ''))
  @IsString()
  PUBLIC_URL = '';

  /** Clave para cifrar las firmas electrónicas (.p12) de la facturación del SRI. Vacía = no se
   *  pueden subir firmas. Si cambia, cada negocio debe volver a subir su firma. */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : ''))
  @IsString()
  SRI_CERT_KEY = '';

  /** Envío de facturas por correo (Brevo). Vacía = no se envían. */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : ''))
  @IsString()
  BREVO_API_KEY = '';

  /** Remitente de los correos (dirección verificada en Brevo). */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : ''))
  @IsString()
  MAIL_FROM = '';

  /** Avisos push al celular (Web Push). Vacías = no se envían. scripts/configurar-avisos.sh
   *  las genera; si cambian, cada dispositivo debe volver a activar los avisos. */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : ''))
  @IsString()
  VAPID_PUBLIC_KEY = '';

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : ''))
  @IsString()
  VAPID_PRIVATE_KEY = '';
}

export function validateEnv(raw: Record<string, unknown>): Env {
  const env = plainToInstance(Env, raw, { exposeDefaultValues: true });
  const errors = validateSync(env, { skipMissingProperties: false, whitelist: false });
  if (errors.length > 0) {
    const detail = errors
      .map((e) => `${e.property}: ${Object.values(e.constraints ?? {}).join(', ')}`)
      .join('; ');
    throw new Error(`Configuración de entorno inválida → ${detail}`);
  }
  // En producción no se acepta arrancar con las claves de ejemplo del repositorio (son públicas:
  // con ellas cualquiera podría falsificar sesiones). scripts/configurar.ps1 genera claves únicas.
  if (env.NODE_ENV === 'production') {
    const ejemplo = /cambia-esto|dev-pepper|dev-jwt|changeme/i;
    const inseguras = (['JWT_ACCESS_SECRET'] as const).filter((k) => ejemplo.test(env[k]));
    // El pepper de los PIN no bloquea el arranque: cambiarlo exige recalcular los PIN guardados,
    // así que en una instalación con datos reales solo se avisa.
    if (ejemplo.test(env.AUTH_PIN_PEPPER)) {
      console.warn(
        'AVISO: AUTH_PIN_PEPPER usa un valor de ejemplo. Cámbialo con ' +
          'scripts/rotar-pepper-servidor.sh (los PIN se conservan).',
      );
    }
    if (inseguras.length > 0) {
      throw new Error(
        `Configuración insegura: ${inseguras.join(', ')} usa un valor de ejemplo. ` +
          'Ejecuta scripts/configurar.ps1 para generar claves únicas.',
      );
    }
  }
  return env;
}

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
  return env;
}

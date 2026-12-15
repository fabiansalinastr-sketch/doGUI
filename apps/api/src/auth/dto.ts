import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class LoginDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail({}, { message: 'Ingresa un correo válido.' })
  email: string;

  @IsString({ message: 'Ingresa tu contraseña.' })
  @MinLength(1, { message: 'Ingresa tu contraseña.' })
  @MaxLength(200)
  password: string;

  /** Local en el que entrar (si la cuenta tiene varios). Sin él: el último usado. */
  @IsOptional()
  @IsUUID('all', { message: 'El local no es válido.' })
  restaurantId?: string;
}

export class SwitchLocalDto {
  @IsUUID('all', { message: 'El local no es válido.' })
  restaurantId: string;

  @IsString({ message: 'Falta el token de sesión.' })
  @MinLength(20)
  @MaxLength(200)
  refreshToken: string;
}

export class PinLoginDto {
  @IsString({ message: 'Este dispositivo no está vinculado.' })
  @MinLength(20, { message: 'Este dispositivo no está vinculado.' })
  @MaxLength(200)
  deviceToken: string;

  @Matches(/^\d{4}$/, { message: 'El PIN debe tener 4 dígitos.' })
  pin: string;
}

export class RefreshDto {
  @IsString({ message: 'Falta el token de sesión.' })
  @MinLength(20)
  @MaxLength(200)
  refreshToken: string;
}

export class LinkDeviceDto {
  @Transform(trim)
  @IsString({ message: 'Ponle un nombre al dispositivo.' })
  @Length(2, 60, { message: 'El nombre debe tener entre 2 y 60 caracteres.' })
  name: string;
}

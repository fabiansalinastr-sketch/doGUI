import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Role } from '@dogui/shared';

const ROLES = Object.values(Role);
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const lower = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export class CreateUserDto {
  @Transform(trim)
  @IsString({ message: 'El nombre es obligatorio.' })
  @Length(2, 80, { message: 'El nombre debe tener entre 2 y 80 caracteres.' })
  name: string;

  @IsIn(ROLES, { message: 'El rol no es válido.' })
  role: Role;

  @IsOptional()
  @Matches(/^\d{4}$/, { message: 'El PIN debe tener 4 dígitos.' })
  pin?: string;

  @IsOptional()
  @Transform(lower)
  @IsEmail({}, { message: 'Ingresa un correo válido.' })
  email?: string;

  @IsOptional()
  @IsString()
  @MinLength(8, { message: 'La contraseña debe tener al menos 8 caracteres.' })
  @MaxLength(200)
  password?: string;
}

export class UpdateUserDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(2, 80, { message: 'El nombre debe tener entre 2 y 80 caracteres.' })
  name?: string;

  @IsOptional()
  @IsIn(ROLES, { message: 'El rol no es válido.' })
  role?: Role;

  @IsOptional()
  @Matches(/^\d{4}$/, { message: 'El PIN debe tener 4 dígitos.' })
  pin?: string;

  @IsOptional()
  @Transform(lower)
  @IsEmail({}, { message: 'Ingresa un correo válido.' })
  email?: string;

  @IsOptional()
  @IsString()
  @MinLength(8, { message: 'La contraseña debe tener al menos 8 caracteres.' })
  @MaxLength(200)
  password?: string;

  @IsOptional()
  @IsBoolean({ message: 'El campo "activo" debe ser verdadero o falso.' })
  active?: boolean;
}

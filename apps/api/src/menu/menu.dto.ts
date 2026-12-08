import {
  DISH_IVA_RATES_BP,
  type DishOptionGroup,
  MAX_OPTION_GROUPS,
  MAX_OPTION_NAME_LENGTH,
  MAX_OPTIONS_PER_GROUP,
  MAX_PRICE_CENTS,
  UPLOADED_PHOTO_RE,
  validateOptionGroups,
} from '@dogui/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  isURL,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateBy,
  type ValidationOptions,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

/**
 * Foto del plato: subida a doGui (/api/media/<id>) o un enlace https. Solo https porque la app
 * se sirve por https y el navegador bloquea imágenes http (contenido mixto).
 */
export function IsPhotoUrl(options?: ValidationOptions) {
  return ValidateBy(
    {
    name: 'isPhotoUrl',
    validator: {
      validate: (v: unknown) =>
        typeof v === 'string' &&
        (UPLOADED_PHOTO_RE.test(v) || isURL(v, { protocols: ['https'], require_protocol: true })),
      defaultMessage: () =>
        'La foto debe subirse desde la app o ser un enlace que empiece con https://.',
    },
    },
    options,
  );
}
import { trim } from '../common/dto';

const BOOL_MSG = { message: 'Debe ser verdadero o falso.' };

class DishOptionDto {
  @IsUUID('4')
  id: string;

  @Transform(trim)
  @IsString()
  @Length(1, MAX_OPTION_NAME_LENGTH, {
    message: `Cada opción debe tener de 1 a ${MAX_OPTION_NAME_LENGTH} caracteres.`,
  })
  name: string;

  @IsInt({ message: 'El precio extra debe estar en centavos (número entero).' })
  @Min(0, { message: 'El precio extra no puede ser negativo.' })
  @Max(MAX_PRICE_CENTS)
  priceCents: number;

  @IsBoolean(BOOL_MSG)
  available: boolean;
}

class DishOptionGroupDto {
  @IsUUID('4')
  id: string;

  @Transform(trim)
  @IsString()
  @Length(1, MAX_OPTION_NAME_LENGTH, {
    message: `El nombre del grupo debe tener de 1 a ${MAX_OPTION_NAME_LENGTH} caracteres.`,
  })
  name: string;

  @IsInt()
  @Min(0)
  @Max(MAX_OPTIONS_PER_GROUP)
  min: number;

  @IsInt()
  @Min(1)
  @Max(MAX_OPTIONS_PER_GROUP)
  max: number;

  @IsArray()
  @ArrayMaxSize(MAX_OPTIONS_PER_GROUP)
  @ValidateNested({ each: true })
  @Type(() => DishOptionDto)
  options: DishOptionDto[];
}

/** Grupos de opciones: estructura válida y reglas coherentes (mínimo ≤ máximo ≤ opciones…). */
function ValidOptionGroups() {
  return ValidateBy({
    name: 'validOptionGroups',
    validator: {
      validate: (v: unknown) =>
        Array.isArray(v) && validateOptionGroups(v as DishOptionGroup[]) === null,
      defaultMessage: (args) =>
        (Array.isArray(args?.value) && validateOptionGroups(args.value as DishOptionGroup[])) ||
        'Las opciones del plato no son válidas.',
    },
  });
}

export class CreateStationDto {
  @Transform(trim)
  @IsString({ message: 'El nombre es obligatorio.' })
  @Length(2, 40, { message: 'El nombre debe tener entre 2 y 40 caracteres.' })
  name: string;
}

export class UpdateStationDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(2, 40, { message: 'El nombre debe tener entre 2 y 40 caracteres.' })
  name?: string;

  @IsOptional()
  @IsBoolean(BOOL_MSG)
  active?: boolean;
}

export class CreateCategoryDto extends CreateStationDto {}
export class UpdateCategoryDto extends UpdateStationDto {}

const cleanIngredients = ({ value }: { value: unknown }) =>
  Array.isArray(value)
    ? value.map((v) => (typeof v === 'string' ? v.trim() : v)).filter((v) => v !== '')
    : value;

export class CreateDishDto {
  @IsUUID('4', { message: 'Elige una categoría.' })
  categoryId: string;

  @IsUUID('4', { message: 'Elige la estación que prepara el plato.' })
  stationId: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5, { message: 'Máximo 5 estaciones adicionales.' })
  @IsUUID('4', { each: true, message: 'Alguna estación adicional no es válida.' })
  extraStationIds?: string[];

  @Transform(trim)
  @IsString({ message: 'El nombre es obligatorio.' })
  @Length(2, 80, { message: 'El nombre debe tener entre 2 y 80 caracteres.' })
  name: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500, { message: 'La descripción admite hasta 500 caracteres.' })
  description?: string;

  @IsOptional()
  @Transform(cleanIngredients)
  @ArrayMaxSize(30, { message: 'Hasta 30 ingredientes.' })
  @IsString({ each: true })
  @Length(1, 60, { each: true, message: 'Cada ingrediente debe tener hasta 60 caracteres.' })
  ingredients?: string[];

  @IsOptional()
  @Transform(cleanIngredients)
  @ArrayMaxSize(8, { message: 'Hasta 8 opciones rápidas.' })
  @IsString({ each: true })
  @Length(1, 40, { each: true, message: 'Cada opción debe tener hasta 40 caracteres.' })
  quickNotes?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_OPTION_GROUPS, { message: `Hasta ${MAX_OPTION_GROUPS} grupos de opciones.` })
  @ValidateNested({ each: true })
  @Type(() => DishOptionGroupDto)
  @ValidOptionGroups()
  optionGroups?: DishOptionGroupDto[];

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsIn([...DISH_IVA_RATES_BP], { message: 'La tarifa de IVA debe ser 0 %, 5 % o 15 %.' })
  ivaRateBp?: number | null;

  @IsInt({ message: 'El precio debe estar en centavos (número entero).' })
  @Min(0, { message: 'El precio no puede ser negativo.' })
  @Max(MAX_PRICE_CENTS, { message: 'El precio es demasiado alto.' })
  priceCents: number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsPhotoUrl()
  @MaxLength(500)
  photoUrl?: string | null;

  @IsOptional()
  @IsBoolean(BOOL_MSG)
  available?: boolean;
}

export class UpdateDishDto {
  @IsOptional()
  @IsUUID('4', { message: 'Elige una categoría.' })
  categoryId?: string;

  @IsOptional()
  @IsUUID('4', { message: 'Elige la estación que prepara el plato.' })
  stationId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5, { message: 'Máximo 5 estaciones adicionales.' })
  @IsUUID('4', { each: true, message: 'Alguna estación adicional no es válida.' })
  extraStationIds?: string[];

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(2, 80, { message: 'El nombre debe tener entre 2 y 80 caracteres.' })
  name?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500, { message: 'La descripción admite hasta 500 caracteres.' })
  description?: string;

  @IsOptional()
  @Transform(cleanIngredients)
  @ArrayMaxSize(30, { message: 'Hasta 30 ingredientes.' })
  @IsString({ each: true })
  @Length(1, 60, { each: true, message: 'Cada ingrediente debe tener hasta 60 caracteres.' })
  ingredients?: string[];

  @IsOptional()
  @Transform(cleanIngredients)
  @ArrayMaxSize(8, { message: 'Hasta 8 opciones rápidas.' })
  @IsString({ each: true })
  @Length(1, 40, { each: true, message: 'Cada opción debe tener hasta 40 caracteres.' })
  quickNotes?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_OPTION_GROUPS, { message: `Hasta ${MAX_OPTION_GROUPS} grupos de opciones.` })
  @ValidateNested({ each: true })
  @Type(() => DishOptionGroupDto)
  @ValidOptionGroups()
  optionGroups?: DishOptionGroupDto[];

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsIn([...DISH_IVA_RATES_BP], { message: 'La tarifa de IVA debe ser 0 %, 5 % o 15 %.' })
  ivaRateBp?: number | null;

  @IsOptional()
  @IsInt({ message: 'El precio debe estar en centavos (número entero).' })
  @Min(0, { message: 'El precio no puede ser negativo.' })
  @Max(MAX_PRICE_CENTS, { message: 'El precio es demasiado alto.' })
  priceCents?: number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsPhotoUrl()
  @MaxLength(500)
  photoUrl?: string | null;

  @IsOptional()
  @IsBoolean(BOOL_MSG)
  available?: boolean;
}

export class AvailabilityDto {
  @IsBoolean(BOOL_MSG)
  available: boolean;
}

export class CreateTableDto {
  @Transform(trim)
  @IsString({ message: 'El nombre es obligatorio.' })
  @Length(1, 30, { message: 'El nombre debe tener entre 1 y 30 caracteres.' })
  name: string;

  @IsInt({ message: 'La capacidad debe ser un número entero.' })
  @Min(1, { message: 'La capacidad mínima es 1.' })
  @Max(50, { message: 'La capacidad máxima es 50.' })
  capacity: number;
}

export class UpdateTableDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 30, { message: 'El nombre debe tener entre 1 y 30 caracteres.' })
  name?: string;

  @IsOptional()
  @IsInt({ message: 'La capacidad debe ser un número entero.' })
  @Min(1, { message: 'La capacidad mínima es 1.' })
  @Max(50, { message: 'La capacidad máxima es 50.' })
  capacity?: number;

  @IsOptional()
  @IsBoolean(BOOL_MSG)
  active?: boolean;
}

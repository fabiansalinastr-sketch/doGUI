import {
  BARCODE_RE,
  DISH_IVA_RATES_BP,
  MAX_AXIS_LABEL,
  MAX_COLORS,
  MAX_PRICE_CENTS,
  MAX_PRODUCT_EXTRA_PHOTOS,
  MAX_SIZES,
} from '@dogui/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { trim } from '../common/dto';
import { IsPhotoUrl } from '../menu/menu.dto';

const MAX_UNITS = 100_000;
const PRICE = { message: 'El precio debe estar en centavos (número entero).' };

class ProductFields {
  @IsOptional()
  @IsBoolean({ message: 'Indica si se muestra en la tienda online.' })
  online?: boolean;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500, { message: 'La descripción admite hasta 500 caracteres.' })
  description?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(60, { message: 'La marca admite hasta 60 caracteres.' })
  brand?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsPhotoUrl()
  @MaxLength(500)
  photoUrl?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_PRODUCT_EXTRA_PHOTOS, {
    message: `Puedes agregar hasta ${MAX_PRODUCT_EXTRA_PHOTOS} fotos más.`,
  })
  @IsPhotoUrl({ each: true })
  @MaxLength(500, { each: true })
  extraPhotos?: string[];

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID('4', { message: 'La categoría no es válida.' })
  categoryId?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsIn([...DISH_IVA_RATES_BP], { message: 'La tarifa de IVA debe ser 0 %, 5 % o 15 %.' })
  ivaRateBp?: number | null;
}

export class CreateProductDto extends ProductFields {
  @Transform(trim)
  @IsString({ message: 'El nombre es obligatorio.' })
  @Length(2, 80, { message: 'El nombre debe tener entre 2 y 80 caracteres.' })
  name: string;

  @IsInt(PRICE)
  @Min(0, { message: 'El precio no puede ser negativo.' })
  @Max(MAX_PRICE_CENTS, { message: 'El precio es demasiado alto.' })
  priceCents: number;

  @IsArray()
  @ArrayMaxSize(MAX_SIZES, { message: `Hasta ${MAX_SIZES} tallas.` })
  @IsString({ each: true })
  @MaxLength(MAX_AXIS_LABEL, { each: true, message: 'Cada talla admite hasta 24 caracteres.' })
  sizes: string[];

  @IsArray()
  @ArrayMaxSize(MAX_COLORS, { message: `Hasta ${MAX_COLORS} colores.` })
  @IsString({ each: true })
  @MaxLength(MAX_AXIS_LABEL, { each: true, message: 'Cada color admite hasta 24 caracteres.' })
  colors: string[];
}

export class UpdateProductDto extends ProductFields {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(2, 80, { message: 'El nombre debe tener entre 2 y 80 caracteres.' })
  name?: string;

  @IsOptional()
  @IsInt(PRICE)
  @Min(0, { message: 'El precio no puede ser negativo.' })
  @Max(MAX_PRICE_CENTS, { message: 'El precio es demasiado alto.' })
  priceCents?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_SIZES, { message: `Hasta ${MAX_SIZES} tallas.` })
  @IsString({ each: true })
  @MaxLength(MAX_AXIS_LABEL, { each: true, message: 'Cada talla admite hasta 24 caracteres.' })
  sizes?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_COLORS, { message: `Hasta ${MAX_COLORS} colores.` })
  @IsString({ each: true })
  @MaxLength(MAX_AXIS_LABEL, { each: true, message: 'Cada color admite hasta 24 caracteres.' })
  colors?: string[];
}

export class UpdateVariantDto {
  @IsOptional()
  @Transform(trim)
  @Matches(BARCODE_RE, {
    message: 'El código debe tener de 4 a 32 letras, números o guiones, sin espacios.',
  })
  barcode?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt(PRICE)
  @Min(0, { message: 'El precio no puede ser negativo.' })
  @Max(MAX_PRICE_CENTS, { message: 'El precio es demasiado alto.' })
  priceCents?: number | null;

  @IsOptional()
  @IsInt({ message: 'El mínimo debe ser un número entero.' })
  @Min(0, { message: 'El mínimo no puede ser negativo.' })
  @Max(MAX_UNITS)
  minStock?: number;

  @IsOptional()
  @IsBoolean({ message: 'Indica sí o no.' })
  active?: boolean;
}

class StockEntryLineDto {
  @IsUUID('4', { message: 'Alguna prenda no es válida.' })
  variantId: string;

  @IsInt({ message: 'La cantidad debe ser un número entero.' })
  @Min(1, { message: 'La cantidad debe ser al menos 1.' })
  @Max(MAX_UNITS, { message: 'La cantidad es demasiado alta.' })
  quantity: number;

  @IsInt({ message: 'El costo debe estar en centavos (número entero).' })
  @Min(0, { message: 'El costo no puede ser negativo.' })
  @Max(MAX_PRICE_CENTS, { message: 'El costo es demasiado alto.' })
  unitCostCents: number;
}

export class StockEntryDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200, { message: 'La nota admite hasta 200 caracteres.' })
  note?: string | null;

  @IsArray()
  @ArrayMinSize(1, { message: 'Agrega al menos una prenda.' })
  @ArrayMaxSize(300, { message: 'Hasta 300 líneas por entrada.' })
  @ValidateNested({ each: true })
  @Type(() => StockEntryLineDto)
  lines: StockEntryLineDto[];
}

export class StockAdjustDto {
  @IsUUID('4', { message: 'La prenda no es válida.' })
  variantId: string;

  @IsInt({ message: 'El stock debe ser un número entero.' })
  @Min(0, { message: 'El stock no puede ser negativo.' })
  @Max(MAX_UNITS)
  newStock: number;

  @Transform(trim)
  @IsString({ message: 'Escribe el motivo del ajuste.' })
  @Length(3, 200, { message: 'Escribe el motivo del ajuste (entre 3 y 200 caracteres).' })
  note: string;
}

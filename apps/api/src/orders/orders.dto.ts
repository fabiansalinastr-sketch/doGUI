import {
  MAX_GUEST_NAME_LENGTH,
  MAX_ITEMS_PER_ROUND,
  MAX_NOTES_LENGTH,
  MAX_QUANTITY,
} from '@dogui/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

const notesTransform = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;

export class NewItemDto {
  @IsUUID('4', { message: 'Falta el identificador del ítem.' })
  clientId: string;

  @IsUUID('4', { message: 'El plato no es válido.' })
  dishId: string;

  @IsInt({ message: 'La cantidad debe ser un número entero.' })
  @Min(1, { message: 'La cantidad mínima es 1.' })
  @Max(MAX_QUANTITY, { message: `La cantidad máxima es ${MAX_QUANTITY}.` })
  quantity: number;

  @IsOptional()
  @Transform(notesTransform)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(MAX_NOTES_LENGTH, {
    message: `Las notas admiten hasta ${MAX_NOTES_LENGTH} caracteres.`,
  })
  notes?: string | null;

  /** Opciones elegidas (guarnición, extras…); el servidor las valida contra el plato. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(40)
  @IsUUID('4', { each: true, message: 'Opción no válida.' })
  optionIds?: string[];
}

class ItemsDto {
  @ArrayMinSize(1, { message: 'Agrega al menos un plato.' })
  @ArrayMaxSize(MAX_ITEMS_PER_ROUND, { message: `Hasta ${MAX_ITEMS_PER_ROUND} líneas por envío.` })
  @ValidateNested({ each: true })
  @Type(() => NewItemDto)
  items: NewItemDto[];
}

export class CreateOrderDto extends ItemsDto {
  @IsUUID('4', { message: 'Falta el identificador del pedido.' })
  clientId: string;

  @IsUUID('4', { message: 'Falta el identificador de la ronda.' })
  roundClientId: string;

  @IsUUID('4', { message: 'Elige una mesa.' })
  tableId: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt({ message: 'El número de personas debe ser un entero.' })
  @Min(1)
  @Max(100)
  guests?: number | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString({ message: 'El nombre debe ser texto.' })
  @MaxLength(MAX_GUEST_NAME_LENGTH, {
    message: `El nombre puede tener hasta ${MAX_GUEST_NAME_LENGTH} caracteres.`,
  })
  guestName?: string | null;
}

export class AddRoundDto extends ItemsDto {
  @IsUUID('4', { message: 'Falta el identificador de la ronda.' })
  clientId: string;
}

export class CancelItemDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(3, 200, { message: 'El motivo debe tener entre 3 y 200 caracteres.' })
  reason?: string;
}

export class MoveOrderDto {
  @IsUUID('4', { message: 'Elige la mesa de destino.' })
  tableId: string;
}

export class SetGuestNameDto {
  @ValidateIf((_, v) => v !== null)
  @IsString({ message: 'El nombre debe ser texto.' })
  @MaxLength(MAX_GUEST_NAME_LENGTH, {
    message: `El nombre puede tener hasta ${MAX_GUEST_NAME_LENGTH} caracteres.`,
  })
  guestName: string | null;
}

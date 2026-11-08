import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsUUID } from 'class-validator';

export const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Nuevo orden de aparición: la lista completa de ids en el orden deseado. */
export class ReorderDto {
  @ArrayMinSize(1, { message: 'Envía al menos un elemento.' })
  @ArrayMaxSize(500)
  @ArrayUnique({ message: 'La lista tiene elementos repetidos.' })
  @IsUUID('4', { each: true, message: 'Hay un identificador no válido.' })
  ids: string[];
}

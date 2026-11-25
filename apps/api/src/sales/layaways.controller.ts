import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  type AuthUser,
  type CancelLayawayRequest,
  type CompleteLayawayRequest,
  type CreateLayawayRequest,
  type LayawayDto,
  MAX_SALE_LINES,
  PayMethod,
  type SaleDto,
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
import { CurrentUser, Roles } from '../auth/decorators';
import { CustomerDtoIn, PaymentDto } from '../cash/cash.controller';
import { trim } from '../common/dto';
import { LayawaysService } from './layaways.service';

const UUID = new ParseUUIDPipe({ version: '4' });

class ItemDto {
  @IsUUID('4', { message: 'Prenda no válida.' })
  variantId: string;

  @IsInt({ message: 'La cantidad debe ser un número entero.' })
  @Min(1)
  @Max(999)
  quantity: number;
}

class CreateLayawayDto {
  @IsUUID('4', { message: 'Falta el identificador del apartado.' })
  clientId: string;

  @Transform(trim)
  @IsString({ message: 'Escribe el nombre del cliente.' })
  @Length(2, 80, { message: 'Escribe el nombre del cliente (entre 2 y 80 caracteres).' })
  customerName: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @Transform(trim)
  @Matches(/^[\d\s+-]{7,16}$/, { message: 'Escribe un número de celular válido.' })
  phone?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La fecha límite no es válida.' })
  dueDate?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  notes?: string | null;

  @IsArray()
  @ArrayMinSize(1, { message: 'Agrega al menos una prenda.' })
  @ArrayMaxSize(MAX_SALE_LINES)
  @ValidateNested({ each: true })
  @Type(() => ItemDto)
  items: ItemDto[];

  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => PaymentDto)
  payments: PaymentDto[];
}

class PaymentsDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Escribe cuánto abona.' })
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => PaymentDto)
  payments: PaymentDto[];
}

class CompleteDto {
  @IsUUID('4', { message: 'Falta el identificador del cobro.' })
  clientId: string;

  @ValidateNested()
  @Type(() => CustomerDtoIn)
  customer: CustomerDtoIn;

  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => PaymentDto)
  payments: PaymentDto[];
}

class CancelDto {
  @Transform(trim)
  @IsString({ message: 'Escribe el motivo.' })
  @Length(3, 200, { message: 'Escribe el motivo (entre 3 y 200 caracteres).' })
  reason: string;

  @IsBoolean()
  refund: boolean;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsIn(Object.values(PayMethod), { message: 'Forma de devolución no válida.' })
  refundMethod?: PayMethod | null;
}

/** Apartados de la tienda: caja y dueño; cancelar, solo el dueño. */
@Controller('layaways')
export class LayawaysController {
  constructor(private readonly svc: LayawaysService) {}

  @Roles('CAJERO')
  @Get()
  list(@Query('todos') all?: string): Promise<LayawayDto[]> {
    return this.svc.list(all !== '1');
  }

  @Roles('CAJERO')
  @Get(':id')
  get(@Param('id', UUID) id: string): Promise<LayawayDto> {
    return this.svc.get(id);
  }

  @Roles('CAJERO')
  @Post()
  @HttpCode(200)
  create(@Body() dto: CreateLayawayDto, @CurrentUser() actor: AuthUser): Promise<LayawayDto> {
    return this.svc.create(dto as CreateLayawayRequest, actor);
  }

  @Roles('CAJERO')
  @Post(':id/payments')
  @HttpCode(200)
  pay(
    @Param('id', UUID) id: string,
    @Body() dto: PaymentsDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<{ layaway: LayawayDto; changeCents: number }> {
    return this.svc.addPayment(id, dto.payments, actor);
  }

  @Roles('CAJERO')
  @Post(':id/complete')
  @HttpCode(200)
  complete(
    @Param('id', UUID) id: string,
    @Body() dto: CompleteDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<{ sale: SaleDto; changeCents: number }> {
    return this.svc.complete(id, dto as CompleteLayawayRequest, actor);
  }

  @Roles('DUENO')
  @Post(':id/cancel')
  @HttpCode(200)
  cancel(
    @Param('id', UUID) id: string,
    @Body() dto: CancelDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<LayawayDto> {
    return this.svc.cancel(id, dto as CancelLayawayRequest, actor);
  }
}

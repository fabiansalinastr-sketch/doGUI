import {
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  type AuthUser,
  type CreateSaleRequest,
  type ExchangeSaleRequest,
  MAX_PRICE_CENTS,
  MAX_SALE_LINES,
  type SaleDto,
  type SaleListItemDto,
} from '@dogui/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { CurrentUser, Roles } from '../auth/decorators';
import { CashModule, CustomerDtoIn, PaymentDto } from '../cash/cash.controller';
import { trim } from '../common/dto';
import { LayawaysController } from './layaways.controller';
import { TicketsController, TicketsService } from './tickets';
import { LayawayRequestsController, LayawayRequestsService } from './layaway-requests';
import { LayawaysService } from './layaways.service';
import { SalesService } from './sales.service';

const UUID = new ParseUUIDPipe({ version: '4' });

class SaleItemDto {
  @IsUUID('4', { message: 'Alguna prenda no es válida.' })
  variantId: string;

  @IsInt({ message: 'La cantidad debe ser un número entero.' })
  @Min(1, { message: 'La cantidad debe ser al menos 1.' })
  @Max(1000, { message: 'La cantidad es demasiado alta.' })
  quantity: number;
}

class SaleDiscountDto {
  @IsIn(['MONTO', 'PORCENTAJE'], { message: 'El tipo de descuento no es válido.' })
  type: 'MONTO' | 'PORCENTAJE';

  @IsInt({ message: 'El descuento debe ser un número entero.' })
  @Min(1, { message: 'El descuento debe ser mayor que cero.' })
  @Max(MAX_PRICE_CENTS)
  value: number;

  @Transform(trim)
  @IsString({ message: 'Escribe el motivo del descuento.' })
  @Length(3, 120, { message: 'Escribe el motivo del descuento (entre 3 y 120 caracteres).' })
  reason: string;
}

class CreateSaleDto {
  @IsUUID('4', { message: 'Falta el identificador de la venta.' })
  clientId: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID('4', { message: 'Ticket no válido.' })
  ticketId?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID('4', { message: 'Vendedor no válido.' })
  sellerId?: string | null;

  @IsArray()
  @ArrayMinSize(1, { message: 'Agrega al menos una prenda.' })
  @ArrayMaxSize(MAX_SALE_LINES, { message: `Hasta ${MAX_SALE_LINES} prendas distintas por venta.` })
  @ValidateNested({ each: true })
  @Type(() => SaleItemDto)
  items: SaleItemDto[];

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @ValidateNested()
  @Type(() => SaleDiscountDto)
  discount?: SaleDiscountDto | null;

  @ValidateNested()
  @Type(() => CustomerDtoIn)
  customer: CustomerDtoIn;

  @IsArray()
  @ArrayMaxSize(10, { message: 'Hasta 10 pagos por venta.' })
  @ValidateNested({ each: true })
  @Type(() => PaymentDto)
  payments: PaymentDto[];
}

class ChargeStoreOrderDto {
  @IsUUID('4', { message: 'Falta el identificador del cobro.' })
  clientId: string;

  @ValidateNested()
  @Type(() => CustomerDtoIn)
  customer: CustomerDtoIn;

  @IsArray()
  @ArrayMaxSize(10, { message: 'Hasta 10 pagos por venta.' })
  @ValidateNested({ each: true })
  @Type(() => PaymentDto)
  payments: PaymentDto[];
}

class ReturnLineDto {
  @IsUUID('4', { message: 'Prenda devuelta no válida.' })
  saleItemId: string;

  @IsInt({ message: 'La cantidad debe ser un número entero.' })
  @Min(0)
  @Max(999)
  quantity: number;
}

class ExchangeDto {
  @IsUUID('4', { message: 'Falta el identificador del cambio.' })
  clientId: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Marca qué prenda devuelve el cliente.' })
  @ArrayMaxSize(MAX_SALE_LINES)
  @ValidateNested({ each: true })
  @Type(() => ReturnLineDto)
  returns: ReturnLineDto[];

  @IsArray()
  @ArrayMinSize(1, { message: 'Agrega la prenda que se lleva.' })
  @ArrayMaxSize(MAX_SALE_LINES, { message: `Hasta ${MAX_SALE_LINES} prendas distintas por venta.` })
  @ValidateNested({ each: true })
  @Type(() => SaleItemDto)
  items: SaleItemDto[];

  @ValidateNested()
  @Type(() => CustomerDtoIn)
  customer: CustomerDtoIn;

  @IsArray()
  @ArrayMaxSize(10, { message: 'Hasta 10 pagos por venta.' })
  @ValidateNested({ each: true })
  @Type(() => PaymentDto)
  payments: PaymentDto[];
}

class VoidSaleDto {
  @Transform(trim)
  @IsString({ message: 'Escribe el motivo de la anulación.' })
  @Length(3, 200, { message: 'Escribe el motivo de la anulación (entre 3 y 200 caracteres).' })
  reason: string;

  @IsIn(['EFECTIVO', 'TARJETA', 'TRANSFERENCIA'], {
    message: 'Indica cómo se devuelve el dinero.',
  })
  refundMethod: 'EFECTIVO' | 'TARJETA' | 'TRANSFERENCIA';
}

/** Ventas de la tienda: las hace caja (y el dueño); anular, solo el dueño. */
@Controller()
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  @Roles('CAJERO')
  @Post('sales')
  @HttpCode(200)
  create(
    @Body() dto: CreateSaleDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<{ sale: SaleDto; changeCents: number }> {
    return this.sales.create(dto as CreateSaleRequest, actor);
  }

  /** Cobrar en caja un pedido de la tienda online (venta con comprobante). */
  @Roles('CAJERO')
  @Post('store-orders/:id/charge')
  @HttpCode(200)
  charge(
    @Param('id', UUID) id: string,
    @Body() dto: ChargeStoreOrderDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<{ sale: SaleDto; changeCents: number }> {
    return this.sales.chargeStoreOrder(
      id,
      dto as Pick<CreateSaleRequest, 'clientId' | 'customer' | 'payments'>,
      actor,
    );
  }

  @Roles('CAJERO')
  @Get('sales')
  list(@Query('q') q?: string): Promise<SaleListItemDto[]> {
    return this.sales.list(typeof q === 'string' ? q.slice(0, 60) : undefined);
  }

  @Roles('CAJERO')
  @Get('sales/:id')
  get(@Param('id', UUID) id: string): Promise<SaleDto> {
    return this.sales.get(id);
  }

  /** Cambio de talla o color: se cobra la diferencia (caja y dueño). */
  @Roles('CAJERO')
  @Post('sales/:id/exchange')
  @HttpCode(200)
  exchange(
    @Param('id', UUID) id: string,
    @Body() dto: ExchangeDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<{ sale: SaleDto; changeCents: number }> {
    return this.sales.exchange(id, dto as ExchangeSaleRequest, actor);
  }

  @Roles('DUENO')
  @Post('sales/:id/void')
  @HttpCode(200)
  void(
    @Param('id', UUID) id: string,
    @Body() dto: VoidSaleDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<SaleDto> {
    return this.sales.void(id, dto, actor);
  }
}

@Module({
  imports: [CashModule],
  controllers: [SalesController, LayawaysController, LayawayRequestsController, TicketsController],
  providers: [SalesService, LayawaysService, LayawayRequestsService, TicketsService],
})
export class SalesModule {}

import {
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UploadedFile,
  UseInterceptors,
  Query,
} from '@nestjs/common';
import {
  type AuthUser,
  type CreateStoreOrderRequest,
  MAX_PRICE_CENTS,
  type PublicStoreDto,
  type PublicStoreOrderDto,
  type OnlineOrdersSummaryDto,
  type OnlinePauseDto,
  type StoreOnlineSettingsDto,
  type StoreOrderDto,
} from '@dogui/shared';
import { Throttle } from '@nestjs/throttler';
import { photoUpload, type UploadedPhoto } from '../media/media.controller';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsNumber,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Equals,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { CurrentUser, Public, Roles } from '../auth/decorators';
import { trim } from '../common/dto';
import { TiendaOnlineService } from './tienda-online.service';

const UUID = new ParseUUIDPipe({ version: '4' });

class OrderItemDto {
  @IsUUID('4', { message: 'Alguna prenda no es válida.' })
  variantId: string;

  @IsInt({ message: 'La cantidad debe ser un número entero.' })
  @Min(1, { message: 'La cantidad debe ser al menos 1.' })
  @Max(60)
  quantity: number;
}

class CreateOrderDto {
  @IsUUID('4', { message: 'Falta el identificador del pedido.' })
  clientId: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Agrega al menos una prenda.' })
  @ArrayMaxSize(40, { message: 'Demasiadas prendas distintas en un pedido.' })
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items: OrderItemDto[];

  @IsIn(['RETIRO', 'ENVIO'], { message: 'Elige cómo recibir el pedido.' })
  delivery: 'RETIRO' | 'ENVIO';

  @IsIn(['TRANSFERENCIA', 'AL_RECIBIR'], { message: 'Elige cómo vas a pagar.' })
  payment: 'TRANSFERENCIA' | 'AL_RECIBIR';

  /** Aceptación del aviso de privacidad (obligatoria para hacer el pedido). */
  @Equals(true, { message: 'Debes aceptar el aviso de privacidad para hacer el pedido.' })
  privacyAccepted: boolean;

  @Transform(trim)
  @IsString({ message: 'Escribe tu nombre.' })
  @Length(2, 80, { message: 'Escribe tu nombre (entre 2 y 80 caracteres).' })
  customerName: string;

  @Transform(trim)
  @Matches(/^[\d\s+-]{7,16}$/, { message: 'Escribe un número de celular válido.' })
  phone: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @Transform(trim)
  @IsEmail({}, { message: 'El correo no es válido.' })
  @MaxLength(150)
  email?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Transform(trim)
  @IsString()
  @MaxLength(250, { message: 'La dirección admite hasta 250 caracteres.' })
  address?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Transform(trim)
  @IsString()
  @MaxLength(200, { message: 'La referencia admite hasta 200 caracteres.' })
  reference?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID('4', { message: 'La zona no es válida.' })
  zoneId?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsNumber({}, { message: 'La ubicación no es válida.' })
  @Min(-90)
  @Max(90)
  lat?: number | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsNumber({}, { message: 'La ubicación no es válida.' })
  @Min(-180)
  @Max(180)
  lng?: number | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Transform(trim)
  @IsString()
  @MaxLength(300, { message: 'La nota admite hasta 300 caracteres.' })
  notes?: string | null;
}

class CancelDto {
  @Transform(trim)
  @IsString({ message: 'Escribe el motivo.' })
  @Length(3, 200, { message: 'Escribe el motivo (entre 3 y 200 caracteres).' })
  reason: string;
}

class DriverDto {
  @ValidateIf((_, v) => v !== null)
  @IsUUID('4', { message: 'El repartidor no es válido.' })
  driverId: string | null;
}

class PaidDto {
  @IsBoolean({ message: 'Indica sí o no.' })
  paid: boolean;
}

class PauseDto {
  /** Minutos de pausa (5 a 1440); null = hasta que la reanuden. */
  @ValidateIf((_, v) => v !== null)
  @IsInt({ message: 'Elige cuánto tiempo pausar.' })
  @Min(5)
  @Max(1440)
  minutes: number | null;
}

class SettingsDto {
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsArray({ message: 'El horario no es válido.' })
  @ArrayMinSize(7)
  @ArrayMaxSize(7)
  hours?: unknown[] | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt({ message: 'El tiempo estimado debe estar en minutos.' })
  @Min(5)
  @Max(600)
  etaMin?: number | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt({ message: 'El tiempo estimado debe estar en minutos.' })
  @Min(5)
  @Max(600)
  etaMax?: number | null;

  @IsOptional()
  @IsBoolean()
  online?: boolean;

  @IsOptional()
  @IsBoolean()
  retiro?: boolean;

  @IsOptional()
  @IsBoolean()
  envio?: boolean;

  @IsOptional()
  @IsInt({ message: 'El costo de envío debe estar en centavos.' })
  @Min(0)
  @Max(MAX_PRICE_CENTS)
  envioCents?: number;

  @IsOptional()
  @IsInt({ message: 'La compra mínima debe estar en centavos.' })
  @Min(0)
  @Max(MAX_PRICE_CENTS)
  envioMinCents?: number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt({ message: 'El monto de envío gratis debe estar en centavos.' })
  @Min(1)
  @Max(MAX_PRICE_CENTS)
  envioGratisDesdeCents?: number | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  whatsapp?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Transform(trim)
  @IsString()
  @MaxLength(500, { message: 'Los datos de pago admiten hasta 500 caracteres.' })
  pagoInfo?: string | null;

  @IsOptional()
  @IsBoolean()
  apartar?: boolean;

  @IsOptional()
  @IsInt({ message: 'Los días del apartado deben ser un número entero.' })
  @Min(1, { message: 'Guarda las prendas al menos 1 día.' })
  @Max(30, { message: 'Guarda las prendas hasta 30 días.' })
  apartarDias?: number;
}

/** Tienda online: catálogo y pedidos del cliente (públicos) y su gestión (tienda). */
@Controller()
export class TiendaOnlineController {
  constructor(private readonly svc: TiendaOnlineService) {}

  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get('tienda-publica/:slug')
  catalog(@Param('slug') slug: string): Promise<PublicStoreDto> {
    return this.svc.catalog(slug);
  }

  @Public()
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  @Post('tienda-publica/:slug/pedidos')
  @HttpCode(200)
  createOrder(
    @Param('slug') slug: string,
    @Body() dto: CreateOrderDto,
  ): Promise<PublicStoreOrderDto> {
    return this.svc.createOrder(slug, dto as CreateStoreOrderRequest);
  }

  /** El cliente adjunta la foto del comprobante de su transferencia (con el enlace privado). */
  @Public()
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @Post('tienda-publica/pedido/:token/comprobante')
  @HttpCode(200)
  @UseInterceptors(photoUpload())
  attachProof(
    @Param('token') token: string,
    @UploadedFile() file: UploadedPhoto | undefined,
  ): Promise<PublicStoreOrderDto> {
    return this.svc.attachProof(token, file);
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('tienda-publica/pedido/:token')
  tracking(@Param('token') token: string): Promise<PublicStoreOrderDto> {
    return this.svc.tracking(token);
  }

  @Roles('CAJERO')
  @Get('store-orders')
  list(@Query('todos') all?: string): Promise<StoreOrderDto[]> {
    return this.svc.list(all !== '1');
  }

  @Roles('CAJERO')
  @Post('store-orders/:id/advance')
  @HttpCode(200)
  advance(@Param('id', UUID) id: string, @CurrentUser() actor: AuthUser): Promise<StoreOrderDto> {
    return this.svc.advance(id, actor);
  }

  @Roles('CAJERO')
  @Post('store-orders/:id/cancel')
  @HttpCode(200)
  cancel(
    @Param('id', UUID) id: string,
    @Body() dto: CancelDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<StoreOrderDto> {
    return this.svc.cancel(id, dto.reason, actor);
  }

  @Roles('CAJERO')
  @Post('store-orders/:id/driver')
  @HttpCode(200)
  driver(
    @Param('id', UUID) id: string,
    @Body() dto: DriverDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<StoreOrderDto> {
    return this.svc.assignDriver(id, dto.driverId, actor);
  }

  @Roles('CAJERO')
  @Post('store-orders/:id/paid')
  @HttpCode(200)
  paid(@Param('id', UUID) id: string, @Body() dto: PaidDto): Promise<StoreOrderDto> {
    return this.svc.setPaid(id, dto.paid);
  }

  @Roles('CAJERO')
  @Get('store-orders/resumen')
  summary(): Promise<OnlineOrdersSummaryDto> {
    return this.svc.summary();
  }

  /** Pausar o reanudar los pedidos online (tienda o restaurante): caja, meseros y dueño. */
  @Roles('CAJERO', 'MESERO')
  @Post('store-online/pause')
  @HttpCode(200)
  pause(@Body() dto: PauseDto): Promise<OnlinePauseDto> {
    return this.svc.pause(dto.minutes);
  }

  @Roles('CAJERO', 'MESERO')
  @Post('store-online/resume')
  @HttpCode(200)
  resume(): Promise<OnlinePauseDto> {
    return this.svc.pause('REANUDAR');
  }

  @Roles('DUENO')
  @Get('store-online')
  settings(): Promise<StoreOnlineSettingsDto> {
    return this.svc.settings();
  }

  @Roles('DUENO')
  @Patch('store-online')
  updateSettings(@Body() dto: SettingsDto): Promise<StoreOnlineSettingsDto> {
    return this.svc.updateSettings(dto as Partial<Omit<StoreOnlineSettingsDto, 'slug' | 'pause'>>);
  }
}

@Module({
  controllers: [TiendaOnlineController],
  providers: [TiendaOnlineService],
  exports: [TiendaOnlineService],
})
export class TiendaOnlineModule {}

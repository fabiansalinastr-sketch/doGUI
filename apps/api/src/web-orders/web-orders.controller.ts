import {
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  UploadedFile,
  UseInterceptors,
  Query,
} from '@nestjs/common';
import {
  type AuthUser,
  type CreateWebOrderRequest,
  MAX_CARTA_UNITS,
  MAX_ITEMS_PER_ROUND,
  type PublicMenuDto,
  type PublicWebOrderDto,
  type WebOrderDto,
  type WebOrdersSummaryDto,
} from '@dogui/shared';
import { Throttle } from '@nestjs/throttler';
import { photoUpload, type UploadedPhoto } from '../media/media.controller';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsIn,
  IsNumber,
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
import { CartaItemDto, CartaModule } from '../carta/carta.controller';
import { trim } from '../common/dto';
import { KdsModule } from '../kds/kds.controller';
import { OrdersModule } from '../orders/orders.module';
import { WebOrdersService } from './web-orders.service';

const UUID = new ParseUUIDPipe({ version: '4' });

class CreateWebOrderDto {
  @IsUUID('4', { message: 'Falta el identificador del pedido.' })
  clientId: string;

  @IsArray({ message: 'Agrega al menos un plato.' })
  @ArrayMinSize(1, { message: 'Agrega al menos un plato.' })
  @ArrayMaxSize(Math.min(MAX_ITEMS_PER_ROUND, MAX_CARTA_UNITS))
  @ValidateNested({ each: true })
  @Type(() => CartaItemDto)
  items: CartaItemDto[];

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

/** Carta online del restaurante (pública) y gestión de sus pedidos (caja y meseros). */
@Controller()
export class WebOrdersController {
  constructor(private readonly svc: WebOrdersService) {}

  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get('pedir-publico/:slug')
  menu(@Param('slug') slug: string): Promise<PublicMenuDto> {
    return this.svc.menu(slug);
  }

  @Public()
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  @Post('pedir-publico/:slug/pedidos')
  @HttpCode(200)
  create(@Param('slug') slug: string, @Body() dto: CreateWebOrderDto): Promise<PublicWebOrderDto> {
    return this.svc.create(slug, dto as CreateWebOrderRequest);
  }

  /** El cliente adjunta la foto del comprobante de su transferencia (con el enlace privado). */
  @Public()
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @Post('pedir-publico/pedido/:token/comprobante')
  @HttpCode(200)
  @UseInterceptors(photoUpload())
  attachProof(
    @Param('token') token: string,
    @UploadedFile() file: UploadedPhoto | undefined,
  ): Promise<PublicWebOrderDto> {
    return this.svc.attachProof(token, file);
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('pedir-publico/pedido/:token')
  tracking(@Param('token') token: string): Promise<PublicWebOrderDto> {
    return this.svc.tracking(token);
  }

  @Roles('CAJERO', 'MESERO')
  @Get('web-orders/resumen')
  summary(): Promise<WebOrdersSummaryDto> {
    return this.svc.summary();
  }

  @Roles('CAJERO', 'MESERO')
  @Get('web-orders')
  list(@Query('todos') all?: string): Promise<WebOrderDto[]> {
    return this.svc.list(all !== '1');
  }

  @Roles('CAJERO', 'MESERO')
  @Post('web-orders/:id/advance')
  @HttpCode(200)
  advance(@Param('id', UUID) id: string, @CurrentUser() actor: AuthUser): Promise<WebOrderDto> {
    return this.svc.advance(id, actor);
  }

  @Roles('CAJERO', 'MESERO')
  @Post('web-orders/:id/cancel')
  @HttpCode(200)
  cancel(
    @Param('id', UUID) id: string,
    @Body() dto: CancelDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<WebOrderDto> {
    return this.svc.cancel(id, dto.reason, actor);
  }

  @Roles('CAJERO', 'MESERO')
  @Post('web-orders/:id/driver')
  @HttpCode(200)
  driver(
    @Param('id', UUID) id: string,
    @Body() dto: DriverDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<WebOrderDto> {
    return this.svc.assignDriver(id, dto.driverId, actor);
  }
}

@Module({
  imports: [CartaModule, OrdersModule, KdsModule],
  controllers: [WebOrdersController],
  providers: [WebOrdersService],
  exports: [WebOrdersService],
})
export class WebOrdersModule {}

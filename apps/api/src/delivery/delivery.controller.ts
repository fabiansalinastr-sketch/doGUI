import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  type AuthUser,
  type DeliveryJobDto,
  type DeliveryZoneDto,
  type DeliveryOverviewDto,
  type DriverDto,
  type LocationAck,
  MAX_PRICE_CENTS,
  type StoreOrderDto,
  type WebOrderDto,
} from '@dogui/shared';
import { Throttle } from '@nestjs/throttler';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { CurrentUser, Roles } from '../auth/decorators';
import { trim } from '../common/dto';
import { TiendaOnlineModule } from '../tienda-online/tienda-online.controller';
import { WebOrdersModule } from '../web-orders/web-orders.controller';
import { DeliveryService } from './delivery.service';

const UUID = new ParseUUIDPipe({ version: '4' });

class ZoneDto {
  @Transform(trim)
  @IsString({ message: 'Escribe el nombre de la zona.' })
  @Length(2, 60, { message: 'El nombre de la zona debe tener entre 2 y 60 caracteres.' })
  name: string;

  @IsInt({ message: 'El costo de envío debe estar en centavos.' })
  @Min(0, { message: 'El costo de envío no puede ser negativo.' })
  @Max(MAX_PRICE_CENTS)
  feeCents: number;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  sortOrder?: number;
}

class ZonePatchDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(2, 60, { message: 'El nombre de la zona debe tener entre 2 y 60 caracteres.' })
  name?: string;

  @IsOptional()
  @IsInt({ message: 'El costo de envío debe estar en centavos.' })
  @Min(0, { message: 'El costo de envío no puede ser negativo.' })
  @Max(MAX_PRICE_CENTS)
  feeCents?: number;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  sortOrder?: number;
}

class LocationDto {
  @IsNumber({}, { message: 'Ubicación no válida.' })
  @Min(-90)
  @Max(90)
  lat: number;

  @IsNumber({}, { message: 'Ubicación no válida.' })
  @Min(-180)
  @Max(180)
  lng: number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsNumber()
  @Min(0)
  @Max(100_000)
  accuracy?: number | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsNumber()
  @Min(0)
  @Max(360)
  heading?: number | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsNumber()
  @Min(0)
  @Max(200)
  speed?: number | null;
}

class DeliverDto {
  @IsOptional()
  @IsBoolean({ message: 'Indica si cobraste.' })
  collected?: boolean;
}

/**
 * Quién puede llevar pedidos: el repartidor y, si no hay uno, quien atiende y se lo asignó
 * («Lo llevo yo»). Cada uno solo ve y mueve sus propias entregas (el dueño, todas).
 */
const CARRIERS = ['REPARTIDOR', 'CAJERO', 'MESERO'] as const;

/** Delivery: zonas (dueño), lista de repartidores (caja) y entregas (repartidor). */
@Controller()
export class DeliveryController {
  constructor(private readonly svc: DeliveryService) {}

  @Roles('DUENO')
  @Get('delivery-zones')
  zones(): Promise<DeliveryZoneDto[]> {
    return this.svc.zones();
  }

  @Roles('DUENO')
  @Post('delivery-zones')
  createZone(@Body() dto: ZoneDto): Promise<DeliveryZoneDto> {
    return this.svc.createZone(dto);
  }

  @Roles('DUENO')
  @Patch('delivery-zones/:id')
  updateZone(@Param('id', UUID) id: string, @Body() dto: ZonePatchDto): Promise<DeliveryZoneDto> {
    return this.svc.updateZone(id, dto);
  }

  @Roles('DUENO')
  @Delete('delivery-zones/:id')
  @HttpCode(204)
  removeZone(@Param('id', UUID) id: string): Promise<void> {
    return this.svc.removeZone(id);
  }

  @Roles('CAJERO', 'MESERO')
  @Get('delivery/overview')
  overview(): Promise<DeliveryOverviewDto> {
    return this.svc.overview();
  }

  @Roles('CAJERO', 'MESERO')
  @Get('delivery/drivers')
  drivers(): Promise<DriverDto[]> {
    return this.svc.drivers();
  }

  @Roles(...CARRIERS)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('delivery/location')
  @HttpCode(200)
  location(@CurrentUser() actor: AuthUser, @Body() dto: LocationDto): Promise<LocationAck> {
    return this.svc.updateLocation(actor, dto);
  }

  @Roles(...CARRIERS)
  @Get('delivery/mine')
  mine(@CurrentUser() actor: AuthUser): Promise<DeliveryJobDto[]> {
    return this.svc.mine(actor);
  }

  @Roles(...CARRIERS)
  @Post('delivery/store-orders/:id/depart')
  @HttpCode(200)
  depart(@Param('id', UUID) id: string, @CurrentUser() actor: AuthUser): Promise<StoreOrderDto> {
    return this.svc.depart(id, actor);
  }

  @Roles(...CARRIERS)
  @Post('delivery/store-orders/:id/deliver')
  @HttpCode(200)
  deliver(
    @Param('id', UUID) id: string,
    @Body() dto: DeliverDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<StoreOrderDto> {
    return this.svc.deliver(id, !!dto.collected, actor);
  }

  @Roles(...CARRIERS)
  @Post('delivery/web-orders/:id/depart')
  @HttpCode(200)
  departWeb(@Param('id', UUID) id: string, @CurrentUser() actor: AuthUser): Promise<WebOrderDto> {
    return this.svc.departWeb(id, actor);
  }

  @Roles(...CARRIERS)
  @Post('delivery/web-orders/:id/deliver')
  @HttpCode(200)
  deliverWeb(
    @Param('id', UUID) id: string,
    @Body() dto: DeliverDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<WebOrderDto> {
    return this.svc.deliverWeb(id, !!dto.collected, actor);
  }
}

@Module({
  imports: [TiendaOnlineModule, WebOrdersModule],
  controllers: [DeliveryController],
  providers: [DeliveryService],
})
export class DeliveryModule {}

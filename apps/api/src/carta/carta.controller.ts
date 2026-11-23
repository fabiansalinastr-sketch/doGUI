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
  type CartaDto,
  type CartaRequestDto,
  MAX_CARTA_UNITS,
  MAX_GUEST_NAME_LENGTH,
  MAX_ITEMS_PER_ROUND,
  MAX_NOTES_LENGTH,
  MAX_QUANTITY,
  type TableQrListDto,
  type TableRequestDto,
  TableRequestKind,
  type TakeawayResponse,
} from '@dogui/shared';
import { Throttle } from '@nestjs/throttler';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { CurrentUser, Public, Roles } from '../auth/decorators';
import { trim } from '../common/dto';
import { OrdersModule } from '../orders/orders.module';
import { CartaService } from './carta.service';

const UUID = new ParseUUIDPipe({ version: '4' });
/** Códigos de QR: base64url de 24 caracteres. */
const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;

export class CartaItemDto {
  @IsUUID('4', { message: 'El plato no es válido.' })
  dishId: string;

  @IsInt({ message: 'La cantidad debe ser un número entero.' })
  @Min(1)
  @Max(MAX_QUANTITY)
  quantity: number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(MAX_NOTES_LENGTH, {
    message: `Las notas admiten hasta ${MAX_NOTES_LENGTH} caracteres.`,
  })
  notes?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(40)
  @IsUUID('4', { each: true, message: 'Opción no válida.' })
  optionIds?: string[];
}

class CreateCartaRequestDto {
  @IsUUID('4')
  clientId: string;

  @IsUUID('4')
  deviceKey: string;

  @IsIn(Object.values(TableRequestKind), { message: 'Solicitud no válida.' })
  kind: TableRequestKind;

  @ValidateIf((o: CreateCartaRequestDto) => o.kind === 'PEDIDO')
  @IsArray({ message: 'Agrega al menos un plato.' })
  @ArrayMaxSize(Math.min(MAX_ITEMS_PER_ROUND, MAX_CARTA_UNITS))
  @ValidateNested({ each: true })
  @Type(() => CartaItemDto)
  items?: CartaItemDto[];

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Transform(trim)
  @IsString()
  @MaxLength(MAX_GUEST_NAME_LENGTH)
  guestName?: string | null;
}

class RejectDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120, { message: 'El motivo es muy largo.' })
  reason?: string;
}

class TokenParam {
  @Matches(TOKEN)
  token: string;
}

/** Carta para el cliente: sin sesión, por el código del QR de su mesa. */
@Public()
@Controller('carta')
export class CartaPublicController {
  constructor(private readonly svc: CartaService) {}

  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get(':token')
  carta(@Param() p: TokenParam): Promise<CartaDto> {
    return this.svc.carta(p.token);
  }

  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @Post(':token/solicitudes')
  create(@Param() p: TokenParam, @Body() dto: CreateCartaRequestDto): Promise<CartaRequestDto> {
    return this.svc.createRequest(p.token, dto);
  }

  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get(':token/solicitudes')
  mine(
    @Param() p: TokenParam,
    @Query('dispositivo', UUID) device: string,
  ): Promise<CartaRequestDto[]> {
    return this.svc.myRequests(p.token, device);
  }
}

/** Personal: solicitudes de las mesas, pedidos para llevar y QR. */
@Controller()
export class CartaStaffController {
  constructor(private readonly svc: CartaService) {}

  @Roles('MESERO', 'CAJERO')
  @Get('table-requests')
  pending(): Promise<TableRequestDto[]> {
    return this.svc.pending();
  }

  @Roles('MESERO', 'CAJERO')
  @Post('table-requests/:id/confirm')
  @HttpCode(204)
  confirm(@Param('id', UUID) id: string, @CurrentUser() user: AuthUser): Promise<void> {
    return this.svc.confirm(id, user);
  }

  @Roles('MESERO', 'CAJERO')
  @Post('table-requests/:id/resolve')
  @HttpCode(204)
  resolve(
    @Param('id', UUID) id: string,
    @Body() dto: RejectDto,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    return this.svc.resolve(id, dto.reason, user);
  }

  @Roles('MESERO', 'CAJERO')
  @Post('tables/takeaway')
  @HttpCode(200)
  takeaway(): Promise<TakeawayResponse> {
    return this.svc.takeaway();
  }

  @Roles('DUENO')
  @Get('tables/qr')
  qr(): Promise<TableQrListDto> {
    return this.svc.qrList();
  }

  @Roles('DUENO')
  @Post('tables/:id/qr/regenerate')
  @HttpCode(204)
  regenerate(@Param('id', UUID) id: string): Promise<void> {
    return this.svc.regenerateQr(id);
  }
}

@Module({
  imports: [OrdersModule],
  controllers: [CartaPublicController, CartaStaffController],
  providers: [CartaService],
  exports: [CartaService],
})
export class CartaModule {}

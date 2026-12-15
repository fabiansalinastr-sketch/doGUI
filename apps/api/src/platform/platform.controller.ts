import {
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  Param,
  Patch,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  type PlatformAdminDto,
  type PlatformCreateRestaurantResponse,
  type PlatformEnterResponse,
  type PlatformLoginResponse,
  type PlatformOverviewDto,
  type PlatformResetPasswordResponse,
  PAYMENT_METHODS,
  type PaidPlan,
  type PaymentMethod,
  type RegisterPaymentResponse,
  type BillingIssuerDto,
  type CommissionReportDto,
  localDateKey,
  type SellerDto,
  TIMEZONE,
  type SubscriptionDto,
  type SubscriptionPaymentDto,
} from '@dogui/shared';
import { Throttle } from '@nestjs/throttler';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { AuthModule } from '../auth/auth.module';
import { Public } from '../auth/decorators';
import { trim } from '../common/dto';
import { RealtimeModule } from '../realtime/realtime.module';
import { CurrentAdmin, type PlatformAdminContext, PlatformGuard } from './platform-auth';
import { PlatformService } from './platform.service';
import { BrevoMailer, Mailer } from '../sri/mailer';
import { CommissionsService, SellersService } from './sellers.service';
import { SubscriptionsService } from './subscriptions.service';
import { SubscriptionInvoicesService } from './subscription-invoices';

const lower = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

class PlatformLoginDto {
  @Transform(lower)
  @IsEmail({}, { message: 'Ingresa un correo válido.' })
  email: string;

  @IsString({ message: 'Ingresa tu contraseña.' })
  @MinLength(1, { message: 'Ingresa tu contraseña.' })
  @MaxLength(200)
  password: string;
}

class CreateRestaurantDto {
  @Transform(trim)
  @IsString()
  @Length(2, 80, { message: 'El nombre debe tener entre 2 y 80 caracteres.' })
  name: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  legalName?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  ruc?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  address?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  phone?: string;

  @Transform(trim)
  @IsString()
  @Length(2, 80, { message: 'Escribe el nombre del dueño.' })
  ownerName: string;

  @Transform(lower)
  @IsEmail({}, { message: 'El correo del dueño no es válido.' })
  ownerEmail: string;

  @IsOptional()
  @IsString()
  @MinLength(8, { message: 'La contraseña debe tener al menos 8 caracteres.' })
  @MaxLength(200)
  ownerPassword?: string;

  @IsOptional()
  @Matches(/^\d{4}$/, { message: 'El PIN debe tener 4 dígitos.' })
  ownerPin?: string;

  @IsOptional()
  @IsIn(['RESTAURANTE', 'TIENDA'], { message: 'Tipo de negocio no válido.' })
  businessType?: 'RESTAURANTE' | 'TIENDA';

  @IsOptional()
  @IsUUID('4', { message: 'Vendedor no válido.' })
  sellerId?: string;
}

class SellerDtoIn {
  @Transform(trim)
  @IsString()
  @Length(2, 80, { message: 'El nombre debe tener entre 2 y 80 caracteres.' })
  name: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  phone?: string;

  @IsOptional()
  @Transform(lower)
  @ValidateIf((o: SellerDtoIn) => !!o.email)
  @IsEmail({}, { message: 'El correo del vendedor no es válido.' })
  email?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  idNumber?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  note?: string;
}

class SellerUpdateDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(2, 80, { message: 'El nombre debe tener entre 2 y 80 caracteres.' })
  name?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  phone?: string;

  @IsOptional()
  @Transform(lower)
  @ValidateIf((o: SellerUpdateDto) => !!o.email)
  @IsEmail({}, { message: 'El correo del vendedor no es válido.' })
  email?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(20)
  idNumber?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  note?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

class MonthQuery {
  @IsOptional()
  @Matches(MONTH_RE, { message: 'El mes debe tener el formato AAAA-MM.' })
  mes?: string;
}

class PaySellerDto {
  @IsUUID('4', { message: 'Vendedor no válido.' })
  sellerId: string;

  @Matches(MONTH_RE, { message: 'El mes debe tener el formato AAAA-MM.' })
  month: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(80)
  reference?: string;
}

class IssuerDto {
  @ValidateIf((o: IssuerDto) => o.issuerRestaurantId !== null)
  @IsUUID('4', { message: 'Negocio no válido.' })
  issuerRestaurantId: string | null;
}

class AssignSellerDto {
  @ValidateIf((o: AssignSellerDto) => o.sellerId !== null)
  @IsUUID('4', { message: 'Vendedor no válido.' })
  sellerId: string | null;
}

class SuspendDto {
  @Transform(trim)
  @IsString()
  @Length(3, 200, { message: 'Escribe el motivo (entre 3 y 200 caracteres).' })
  reason: string;
}

class DeleteRestaurantDto {
  @IsString()
  @Length(1, 200, { message: 'Escribe el nombre del negocio para confirmar.' })
  confirmName: string;
}

class RegisterPaymentDto {
  @IsIn(['MENSUAL', 'ANUAL'], { message: 'Elige el plan: mensual o anual.' })
  plan: PaidPlan;

  @IsIn(PAYMENT_METHODS, { message: 'Elige cómo pagó.' })
  method: PaymentMethod;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(80)
  reference?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  note?: string;
}

class SetPaidUntilDto {
  /** YYYY-MM-DD, o null para quitar el plan. */
  @ValidateIf((o: SetPaidUntilDto) => o.paidUntil !== null)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La fecha debe tener el formato AAAA-MM-DD.' })
  paidUntil: string | null;
}

const UUID = new ParseUUIDPipe({ version: '4' });

/**
 * API de la plataforma doGui. @Public() la saca de la autenticación de restaurantes; cada ruta
 * (salvo el ingreso) exige el token de administrador con PlatformGuard.
 */
@Public()
@Controller('plataforma')
export class PlatformController {
  constructor(
    private readonly platform: PlatformService,
    private readonly subscriptions: SubscriptionsService,
    private readonly sellers: SellersService,
    private readonly commissions: CommissionsService,
    private readonly invoices: SubscriptionInvoicesService,
  ) {}

  // Cuenta con más poder del sistema: pocos intentos por minuto y por dispositivo.
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  login(@Body() dto: PlatformLoginDto): Promise<PlatformLoginResponse> {
    return this.platform.login(dto.email, dto.password);
  }

  @UseGuards(PlatformGuard)
  @Get('me')
  me(@CurrentAdmin() admin: PlatformAdminContext): PlatformAdminDto {
    return admin;
  }

  @UseGuards(PlatformGuard)
  @Get('resumen')
  overview(): Promise<PlatformOverviewDto> {
    return this.platform.overview();
  }

  @UseGuards(PlatformGuard)
  @Post('restaurantes')
  createRestaurant(
    @Body() dto: CreateRestaurantDto,
    @CurrentAdmin() admin: PlatformAdminContext,
  ): Promise<PlatformCreateRestaurantResponse> {
    return this.platform.createRestaurant(dto, admin);
  }

  /** Soporte: entrar al negocio como su dueño (queda registrado en el negocio). */
  @UseGuards(PlatformGuard)
  @Post('restaurantes/:id/entrar')
  @HttpCode(200)
  enterAsOwner(
    @Param('id', UUID) id: string,
    @CurrentAdmin() admin: PlatformAdminContext,
  ): Promise<PlatformEnterResponse> {
    return this.platform.enterAsOwner(id, admin);
  }

  /** Dueño que olvidó su contraseña: genera una temporal (se muestra una sola vez). */
  @UseGuards(PlatformGuard)
  @Post('duenos/:id/restablecer-clave')
  @HttpCode(200)
  resetOwnerPassword(
    @Param('id', UUID) id: string,
    @CurrentAdmin() admin: PlatformAdminContext,
  ): Promise<PlatformResetPasswordResponse> {
    return this.platform.resetOwnerPassword(id, admin);
  }

  @UseGuards(PlatformGuard)
  @Post('restaurantes/:id/suspender')
  @HttpCode(204)
  suspend(
    @Param('id', UUID) id: string,
    @Body() dto: SuspendDto,
    @CurrentAdmin() admin: PlatformAdminContext,
  ): Promise<void> {
    return this.platform.suspend(id, dto.reason, admin);
  }

  /** Pagos de la suscripción del negocio, del más reciente al más antiguo. */
  @UseGuards(PlatformGuard)
  @Get('restaurantes/:id/pagos')
  payments(@Param('id', UUID) id: string): Promise<SubscriptionPaymentDto[]> {
    return this.subscriptions.listPayments(id);
  }

  /** Registra un pago: extiende el vencimiento y reactiva si estaba suspendido por falta de pago. */
  @UseGuards(PlatformGuard)
  @Post('restaurantes/:id/pagos')
  registerPayment(
    @Param('id', UUID) id: string,
    @Body() dto: RegisterPaymentDto,
    @CurrentAdmin() admin: PlatformAdminContext,
  ): Promise<RegisterPaymentResponse> {
    return this.subscriptions.registerPayment(id, dto, admin);
  }

  /** Vencimiento a mano (cortesía, prueba más larga) o quitar el plan. */
  @UseGuards(PlatformGuard)
  @Put('restaurantes/:id/vencimiento')
  setPaidUntil(
    @Param('id', UUID) id: string,
    @Body() dto: SetPaidUntilDto,
    @CurrentAdmin() admin: PlatformAdminContext,
  ): Promise<{ subscription: SubscriptionDto; reactivated: boolean }> {
    return this.subscriptions.setPaidUntil(id, dto.paidUntil, admin);
  }

  @UseGuards(PlatformGuard)
  @Get('vendedores')
  listSellers(): Promise<SellerDto[]> {
    return this.sellers.list();
  }

  @UseGuards(PlatformGuard)
  @Post('vendedores')
  createSeller(@Body() dto: SellerDtoIn): Promise<SellerDto> {
    return this.sellers.create(dto);
  }

  @UseGuards(PlatformGuard)
  @Patch('vendedores/:id')
  updateSeller(@Param('id', UUID) id: string, @Body() dto: SellerUpdateDto): Promise<SellerDto> {
    return this.sellers.update(id, dto);
  }

  /** Cuenta de doGui que factura las suscripciones y si está lista. */
  @UseGuards(PlatformGuard)
  @Get('facturacion')
  billingIssuer(): Promise<BillingIssuerDto> {
    return this.invoices.issuerStatus();
  }

  @UseGuards(PlatformGuard)
  @Put('facturacion')
  setBillingIssuer(@Body() dto: IssuerDto): Promise<BillingIssuerDto> {
    return this.invoices.setIssuer(dto.issuerRestaurantId);
  }

  /** Emite la factura de un pago que no la tiene (con los datos actuales del negocio). */
  @UseGuards(PlatformGuard)
  @Post('pagos/:id/factura')
  @HttpCode(200)
  async reissueInvoice(@Param('id', UUID) id: string): Promise<{ notice: string | null }> {
    return { notice: await this.invoices.reissue(id) };
  }

  /** PDF (RIDE) de la factura de un pago. */
  @UseGuards(PlatformGuard)
  @Get('pagos/:id/factura.pdf')
  invoicePdf(@Param('id', UUID) id: string): Promise<{ fileName: string; base64: string }> {
    return this.invoices.pdf(id);
  }

  /** Comisiones de un mes (por defecto el actual, hora de Ecuador), por vendedor. */
  @UseGuards(PlatformGuard)
  @Get('comisiones')
  commissionReport(@Query() q: MonthQuery): Promise<CommissionReportDto> {
    return this.commissions.report(q.mes ?? localDateKey(new Date(), TIMEZONE).slice(0, 7));
  }

  /** Registra que se le pagó al vendedor lo pendiente de ese mes. */
  @UseGuards(PlatformGuard)
  @Post('comisiones/pagar')
  @HttpCode(200)
  paySeller(
    @Body() dto: PaySellerDto,
    @CurrentAdmin() admin: PlatformAdminContext,
  ): Promise<CommissionReportDto> {
    return this.commissions.pay(dto, admin);
  }

  /** A qué vendedor queda el negocio (para su comisión). */
  @UseGuards(PlatformGuard)
  @Put('restaurantes/:id/vendedor')
  @HttpCode(204)
  assignSeller(
    @Param('id', UUID) id: string,
    @Body() dto: AssignSellerDto,
    @CurrentAdmin() admin: PlatformAdminContext,
  ): Promise<void> {
    return this.sellers.assign(id, dto, admin);
  }

  @UseGuards(PlatformGuard)
  @Post('restaurantes/:id/reactivar')
  @HttpCode(204)
  reactivate(
    @Param('id', UUID) id: string,
    @CurrentAdmin() admin: PlatformAdminContext,
  ): Promise<void> {
    return this.platform.reactivate(id, admin);
  }

  /** Negocio que ya no funciona: sin acceso y fuera de la lista (se puede restaurar). */
  @UseGuards(PlatformGuard)
  @Post('restaurantes/:id/archivar')
  @HttpCode(204)
  archive(
    @Param('id', UUID) id: string,
    @CurrentAdmin() admin: PlatformAdminContext,
  ): Promise<void> {
    return this.platform.archive(id, admin);
  }

  @UseGuards(PlatformGuard)
  @Post('restaurantes/:id/restaurar')
  @HttpCode(204)
  restore(
    @Param('id', UUID) id: string,
    @CurrentAdmin() admin: PlatformAdminContext,
  ): Promise<void> {
    return this.platform.restore(id, admin);
  }

  /** Borra para siempre un negocio archivado que nunca pagó la suscripción. */
  @UseGuards(PlatformGuard)
  @Post('restaurantes/:id/eliminar')
  @HttpCode(204)
  remove(
    @Param('id', UUID) id: string,
    @Body() dto: DeleteRestaurantDto,
    @CurrentAdmin() admin: PlatformAdminContext,
  ): Promise<void> {
    return this.platform.remove(id, dto.confirmName, admin);
  }
}

@Module({
  imports: [AuthModule, RealtimeModule],
  controllers: [PlatformController],
  providers: [
    PlatformService,
    PlatformGuard,
    SubscriptionsService,
    SellersService,
    CommissionsService,
    SubscriptionInvoicesService,
    { provide: Mailer, useClass: BrevoMailer },
  ],
})
export class PlatformModule {}

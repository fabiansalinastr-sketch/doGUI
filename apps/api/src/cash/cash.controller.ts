import {
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  type AuthUser,
  type BillDto,
  type BillingOverviewDto,
  type CashSessionDto,
  type CreditNoteDto,
  type InvoiceListItemDto,
  PayMethod,
  type CustomerDto,
  type CustomerExportDto,
  type AnonymizeOnlineResult,
  type CustomerPrivacyItemDto,
  type OnlineOrderExportDto,
  type OnlineOrderPersonDto,
  type InvoiceDto,
  type PayBillResponse,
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
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { type Response } from 'express';
import { CurrentUser, Roles } from '../auth/decorators';
import { trim } from '../common/dto';
import { BillingService } from './billing.service';
import { CashSessionsService } from './cash-sessions.service';
import { CreditNotesService } from './credit-notes.service';
import { type AnonymizeCustomerResult, CustomerPrivacyService } from './customer-privacy.service';
import { OnlineRetentionService } from './online-retention.service';
import { FacturacionService, FacturacionSimuladaService } from './facturacion.service';

const MAX_CENTS = 100_000_00;

// ─────────────────────────── DTOs ───────────────────────────

class PhoneBodyDto {
  @Transform(trim)
  @IsString({ message: 'Escribe el celular.' })
  @MaxLength(20)
  phone: string;
}

class OpenCashDto {
  @IsInt({ message: 'El monto inicial debe estar en centavos (número entero).' })
  @Min(0, { message: 'El monto inicial no puede ser negativo.' })
  @Max(MAX_CENTS)
  openingCents: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  notes?: string;
}

class CloseCashDto {
  @IsInt({ message: 'El efectivo contado debe estar en centavos (número entero).' })
  @Min(0, { message: 'El efectivo contado no puede ser negativo.' })
  @Max(MAX_CENTS)
  countedCashCents: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  notes?: string;
}

class CreateBillsDto {
  @IsIn(['NINGUNA', 'IGUALES', 'ITEMS'], { message: 'Modo de división no válido.' })
  mode: 'NINGUNA' | 'IGUALES' | 'ITEMS';

  @ValidateIf((o: CreateBillsDto) => o.mode === 'IGUALES')
  @IsInt({ message: 'Indica en cuántas partes dividir.' })
  parts?: number;

  @ValidateIf((o: CreateBillsDto) => o.mode === 'ITEMS')
  @IsArray({ message: 'Reparte los platos en partes.' })
  @ArrayMaxSize(20)
  @IsArray({ each: true })
  groups?: string[][];
}

class DiscountDto {
  @ValidateIf((_, v) => v !== null)
  @IsIn(['MONTO', 'PORCENTAJE'], { message: 'El tipo de descuento no es válido.' })
  type: 'MONTO' | 'PORCENTAJE' | null;

  @ValidateIf((o: DiscountDto) => o.type !== null)
  @IsInt({ message: 'El descuento debe ser un número entero (centavos o puntos básicos).' })
  @Min(1, { message: 'El descuento debe ser mayor que cero.' })
  value?: number;

  @ValidateIf((o: DiscountDto) => o.type !== null)
  @Transform(trim)
  @IsString({ message: 'Indica el motivo del descuento.' })
  @Length(3, 200, { message: 'El motivo debe tener entre 3 y 200 caracteres.' })
  reason?: string;
}

export class PaymentDto {
  @IsIn(['EFECTIVO', 'TARJETA', 'TRANSFERENCIA'], { message: 'Método de pago no válido.' })
  method: 'EFECTIVO' | 'TARJETA' | 'TRANSFERENCIA';

  @IsInt({ message: 'El monto debe estar en centavos (número entero).' })
  @Min(1, { message: 'Cada pago debe ser mayor que cero.' })
  @Max(MAX_CENTS)
  amountCents: number;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt({ message: 'El efectivo recibido debe estar en centavos.' })
  @Min(0)
  @Max(MAX_CENTS)
  receivedCents?: number | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(60)
  reference?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @Transform(trim)
  @IsString()
  @MaxLength(100, { message: 'El nombre del titular es muy largo.' })
  payerName?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID('4', { message: 'La foto del comprobante no es válida.' })
  proofMediaId?: string | null;
}

export class CustomerDtoIn {
  @IsIn(['CONSUMIDOR_FINAL', 'CEDULA', 'RUC', 'TELEFONO'], {
    message: 'Tipo de cliente no válido.',
  })
  idType: 'CONSUMIDOR_FINAL' | 'CEDULA' | 'RUC' | 'TELEFONO';

  @ValidateIf((o: CustomerDtoIn) => o.idType !== 'CONSUMIDOR_FINAL')
  @IsString({ message: 'Ingresa la cédula, el RUC o el teléfono.' })
  @Length(7, 20, { message: 'La identificación no es válida.' })
  idNumber?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(150)
  name?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @IsString()
  @MaxLength(150)
  email?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @IsString()
  @MaxLength(20)
  phone?: string | null;
}

class PayDto {
  @IsArray()
  @ArrayMinSize(0)
  @ArrayMaxSize(10, { message: 'Hasta 10 pagos por cuenta.' })
  @ValidateNested({ each: true })
  @Type(() => PaymentDto)
  payments: PaymentDto[];

  @ValidateNested()
  @Type(() => CustomerDtoIn)
  customer: CustomerDtoIn;
}

const UUID = new ParseUUIDPipe({ version: '4' });

class CreditNoteBodyDto {
  @Transform(trim)
  @IsString({ message: 'Escribe el motivo de la anulación.' })
  @Length(3, 300, { message: 'El motivo debe tener entre 3 y 300 caracteres.' })
  reason: string;

  @IsIn(Object.values(PayMethod), { message: 'Indica cómo se devuelve el dinero.' })
  refundMethod: PayMethod;
}

// ─────────────────────────── Controlador ───────────────────────────

@Roles('CAJERO')
@Controller()
export class CashController {
  constructor(
    private readonly cash: CashSessionsService,
    private readonly billing: BillingService,
    private readonly creditNotes: CreditNotesService,
    private readonly privacy: CustomerPrivacyService,
  ) {}

  /** Caja abierta (204 si está cerrada). */
  @Get('cash-sessions/current')
  async current(@Res({ passthrough: true }) res: Response): Promise<CashSessionDto | undefined> {
    const s = await this.cash.current();
    if (!s) res.status(204);
    return s ?? undefined;
  }

  @Get('cash-sessions')
  history(
    @Query('limite', new ParseIntPipe({ optional: true })) limit?: number,
  ): Promise<CashSessionDto[]> {
    return this.cash.history(limit);
  }

  @Get('cash-sessions/:id')
  session(@Param('id', UUID) id: string): Promise<CashSessionDto> {
    return this.cash.get(id);
  }

  @Post('cash-sessions/open')
  open(@Body() dto: OpenCashDto, @CurrentUser() user: AuthUser): Promise<CashSessionDto> {
    return this.cash.open(dto.openingCents, dto.notes, user);
  }

  @Post('cash-sessions/:id/close')
  @HttpCode(200)
  close(
    @Param('id', UUID) id: string,
    @Body() dto: CloseCashDto,
    @CurrentUser() user: AuthUser,
  ): Promise<CashSessionDto> {
    return this.cash.close(id, dto.countedCashCents, dto.notes, user);
  }

  @Get('orders/:id/billing')
  overview(@Param('id', UUID) id: string): Promise<BillingOverviewDto> {
    return this.billing.overview(id);
  }

  @Post('orders/:id/bills')
  @HttpCode(200)
  createBills(
    @Param('id', UUID) id: string,
    @Body() dto: CreateBillsDto,
  ): Promise<BillingOverviewDto> {
    // Los ids de cada grupo se validan en el servicio contra los platos cobrables del pedido.
    return this.billing.createBills(id, dto);
  }

  @Post('orders/:id/bills/reset')
  @HttpCode(200)
  resetBills(@Param('id', UUID) id: string): Promise<BillingOverviewDto> {
    return this.billing.resetBills(id);
  }

  @Post('bills/:id/discount')
  @HttpCode(200)
  discount(
    @Param('id', UUID) id: string,
    @Body() dto: DiscountDto,
    @CurrentUser() user: AuthUser,
  ): Promise<BillDto> {
    return this.billing.discount(id, dto, user);
  }

  @Post('bills/:id/pay')
  @HttpCode(200)
  pay(
    @Param('id', UUID) id: string,
    @Body() dto: PayDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PayBillResponse> {
    const customer =
      dto.customer.idType === 'CONSUMIDOR_FINAL'
        ? { idType: 'CONSUMIDOR_FINAL' as const, name: dto.customer.name ?? null }
        : { ...dto.customer, idType: dto.customer.idType, idNumber: dto.customer.idNumber ?? '' };
    return this.billing.pay(id, { payments: dto.payments, customer }, user);
  }

  @Get('customers/lookup')
  async lookup(
    @Query('q') q: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CustomerDto | undefined> {
    const c = await this.billing.lookupCustomer(q ?? '');
    if (!c) res.status(204);
    return c ?? undefined;
  }

  /** Lista/busca clientes para atender solicitudes de privacidad. Solo el dueño. */
  @Roles('DUENO')
  @Get('customers')
  customers(@Query('q') q?: string): Promise<CustomerPrivacyItemDto[]> {
    return this.privacy.search(typeof q === 'string' ? q.slice(0, 60) : undefined);
  }

  /** Exporta los datos de un cliente (derecho de acceso y portabilidad). Solo el dueño. */
  @Roles('DUENO')
  @Get('customers/:id/export')
  exportCustomer(@Param('id', UUID) id: string): Promise<CustomerExportDto> {
    return this.privacy.export(id);
  }

  /** Personas con pedidos online (agrupadas por celular). Solo el dueño. */
  @Roles('DUENO')
  @Get('privacy/online-orders')
  onlinePeople(@Query('q') q?: string): Promise<OnlineOrderPersonDto[]> {
    return this.privacy.searchOnline(typeof q === 'string' ? q.slice(0, 60) : undefined);
  }

  @Roles('DUENO')
  @Get('privacy/online-orders/export')
  exportOnline(@Query('phone') phone?: string): Promise<OnlineOrderExportDto> {
    return this.privacy.exportOnline(typeof phone === 'string' ? phone.slice(0, 20) : '');
  }

  @Roles('DUENO')
  @Post('privacy/online-orders/anonymize')
  @HttpCode(200)
  anonymizeOnline(@Body() dto: PhoneBodyDto): Promise<AnonymizeOnlineResult> {
    return this.privacy.anonymizeOnline(dto.phone);
  }

  /** Borra los datos personales de un cliente (derecho de supresión). Solo el dueño. */
  @Roles('DUENO')
  @Post('customers/:id/anonymize')
  @HttpCode(200)
  anonymizeCustomer(@Param('id', UUID) id: string): Promise<AnonymizeCustomerResult> {
    return this.privacy.anonymize(id);
  }

  @Get('invoices')
  invoices(@Query('q') q?: string): Promise<InvoiceListItemDto[]> {
    return this.creditNotes.list(typeof q === 'string' ? q.slice(0, 60) : undefined);
  }

  /** Anula un comprobante con nota de crédito. Solo el dueño (la devolución sale de la caja). */
  @Roles('DUENO')
  @Post('invoices/:id/credit-note')
  creditNote(
    @Param('id', UUID) id: string,
    @Body() dto: CreditNoteBodyDto,
    @CurrentUser() user: AuthUser,
  ): Promise<CreditNoteDto> {
    return this.creditNotes.create(id, dto.reason, dto.refundMethod, user);
  }

  @Get('invoices/:id')
  invoice(@Param('id', UUID) id: string): Promise<InvoiceDto> {
    return this.billing.invoice(id);
  }
}

@Module({
  controllers: [CashController],
  providers: [
    CashSessionsService,
    BillingService,
    CreditNotesService,
    CustomerPrivacyService,
    OnlineRetentionService,
    { provide: FacturacionService, useClass: FacturacionSimuladaService },
  ],
  exports: [CashSessionsService, BillingService],
})
export class CashModule {}

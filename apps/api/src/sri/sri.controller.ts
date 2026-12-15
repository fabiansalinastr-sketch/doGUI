import {
  Body,
  Controller,
  Delete,
  Get,
  Global,
  HttpCode,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  SRI_ENVIRONMENTS,
  type ElectronicDocDto,
  type SriEnvironment,
  type SriSettingsDto,
} from '@dogui/shared';
import {
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Roles } from '../auth/decorators';
import { SriHttpClient, SriClient } from './sri-client';
import { BrevoMailer, Mailer } from './mailer';
import { SriService } from './sri.service';
import { SriWorker } from './sri.worker';

class CertificateDto {
  @IsString()
  @MinLength(100)
  @MaxLength(140_000)
  p12Base64!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  password!: string;
}

class EmailDto {
  @IsOptional()
  @IsEmail({}, { message: 'Escribe un correo válido.' })
  @MaxLength(200)
  email?: string;
}

const SERIE = /^(?!000)\d{3}$/;

class SeriesDto {
  @Matches(SERIE, { message: 'El establecimiento son 3 dígitos, por ejemplo 001.' })
  establishment!: string;

  @Matches(SERIE, { message: 'El punto de emisión son 3 dígitos, por ejemplo 001.' })
  emissionPoint!: string;

  @IsInt({ message: 'El próximo número de factura debe ser un número entero.' })
  @Min(1, { message: 'El próximo número de factura debe ser 1 o mayor.' })
  @Max(999_999_999)
  nextInvoice!: number;

  @IsInt({ message: 'El próximo número de nota de crédito debe ser un número entero.' })
  @Min(1, { message: 'El próximo número de nota de crédito debe ser 1 o mayor.' })
  @Max(999_999_999)
  nextCreditNote!: number;
}

class EnvironmentDto {
  @IsIn(SRI_ENVIRONMENTS)
  environment!: SriEnvironment;
}

@Controller('sri')
@Roles('DUENO')
export class SriController {
  constructor(private readonly sri: SriService) {}

  @Get('settings')
  settings(): Promise<SriSettingsDto> {
    return this.sri.settings();
  }

  @Put('certificate')
  upload(@Body() dto: CertificateDto): Promise<SriSettingsDto> {
    return this.sri.uploadCertificate(dto.p12Base64, dto.password);
  }

  @Delete('certificate')
  remove(): Promise<SriSettingsDto> {
    return this.sri.removeCertificate();
  }

  @Put('environment')
  environment(@Body() dto: EnvironmentDto): Promise<SriSettingsDto> {
    return this.sri.setEnvironment(dto.environment);
  }

  @Put('series')
  series(@Body() dto: SeriesDto): Promise<SriSettingsDto> {
    return this.sri.setSeries(dto);
  }

  @Get('documents')
  list(@Query('filtro') filter?: string): Promise<ElectronicDocDto[]> {
    return this.sri.list(filter);
  }

  @Post('documents/:id/retry')
  @HttpCode(200)
  retry(@Param('id', ParseUUIDPipe) id: string): Promise<{ ok: true }> {
    return this.sri.retry(id);
  }

  /** Envía (o reenvía) el comprobante autorizado por correo; `email` opcional cambia el destino. */
  @Post('documents/:id/email')
  @HttpCode(200)
  email(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: EmailDto,
  ): Promise<{ sent: true; to: string } | { sent: false; reason: string }> {
    return this.sri.sendEmail(id, dto.email);
  }

  /** XML para entregar al cliente (la pantalla lo guarda como archivo). */
  @Get('documents/:id/pdf')
  pdf(@Param('id', ParseUUIDPipe) id: string): Promise<{ fileName: string; base64: string }> {
    return this.sri.pdf(id);
  }

  @Get('documents/:id/xml')
  xml(@Param('id', ParseUUIDPipe) id: string): Promise<{ fileName: string; xml: string }> {
    return this.sri.xml(id);
  }
}

/** Global: el cobro (restaurante y tienda) avisa al proceso de envío sin importar el módulo. */
@Global()
@Module({
  controllers: [SriController],
  providers: [
    SriService,
    SriWorker,
    { provide: SriClient, useClass: SriHttpClient },
    { provide: Mailer, useClass: BrevoMailer },
  ],
  exports: [SriService, SriWorker],
})
export class SriModule {}

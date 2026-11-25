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
import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { Roles } from '../auth/decorators';
import { SriHttpClient, SriClient } from './sri-client';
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

  @Get('documents')
  list(@Query('filtro') filter?: string): Promise<ElectronicDocDto[]> {
    return this.sri.list(filter);
  }

  @Post('documents/:id/retry')
  @HttpCode(200)
  retry(@Param('id', ParseUUIDPipe) id: string): Promise<{ ok: true }> {
    return this.sri.retry(id);
  }

  /** XML para entregar al cliente (la pantalla lo guarda como archivo). */
  @Get('documents/:id/xml')
  xml(@Param('id', ParseUUIDPipe) id: string): Promise<{ fileName: string; xml: string }> {
    return this.sri.xml(id);
  }
}

/** Global: el cobro (restaurante y tienda) avisa al proceso de envío sin importar el módulo. */
@Global()
@Module({
  controllers: [SriController],
  providers: [SriService, SriWorker, { provide: SriClient, useClass: SriHttpClient }],
  exports: [SriService, SriWorker],
})
export class SriModule {}

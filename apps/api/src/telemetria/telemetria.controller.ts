import { timingSafeEqual } from 'node:crypto';
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  NotFoundException,
  Post,
  Query,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Public } from '../auth/decorators';
import { PlatformGuard } from '../platform/platform-auth';
import { TelemetriaService, type TelemetriaResumen } from './telemetria.service';

class LecturaDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  @Matches(/^[A-Za-z0-9_-]+$/, { message: 'dispositivo: solo letras, números, - y _' })
  dispositivo: string;

  @IsString()
  @MinLength(1)
  @MaxLength(40)
  evento: string;

  // El nodo manda -127 si el sensor no está conectado: se acepta y el servicio lo guarda vacío.
  @IsOptional() @IsNumber() @Min(-200) @Max(200) tempC?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(5000) corrienteL1?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(5000) corrienteL2?: number;
  @IsOptional() @IsNumber() @Min(-200) @Max(20) rssi?: number;
  @IsOptional() @IsNumber() @Min(-50) @Max(50) snr?: number;
  @IsOptional() @IsBoolean() conBateria?: boolean;
  @IsOptional() @IsBoolean() tapaAbierta?: boolean;
  @IsOptional() @IsInt() @Min(0) paquetes?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1000) voltaje?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(2000000) potenciaW?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(1000000000) energiaKwh?: number;
  // Lecturas guardadas sin internet: cuántos segundos hace que ocurrieron (máximo 30 días).
  @IsOptional() @IsInt() @Min(0) @Max(2592000) haceSegundos?: number;
}

class ResumenQuery {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  dispositivo?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(24 * 90)
  horas?: number;
}

function clavesIguales(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Recepción de las lecturas del monitor de transformador. El receptor (ESP32) las envía por
 * HTTPS con la clave de TELEMETRIA_KEY en la cabecera X-Telemetria-Key. Si la variable no está
 * definida, la ruta no existe (404): el módulo queda apagado.
 */
@Public()
@Controller('telemetria')
export class TelemetriaIngestController {
  constructor(private readonly telemetria: TelemetriaService) {}

  @Post('lecturas')
  @HttpCode(204)
  async recibir(
    @Headers('x-telemetria-key') clave: string | undefined,
    @Body() dto: LecturaDto,
  ): Promise<void> {
    const esperada = process.env.TELEMETRIA_KEY;
    if (!esperada) throw new NotFoundException();
    if (!clave || !clavesIguales(clave, esperada)) throw new UnauthorizedException();
    await this.telemetria.guardar(dto);
  }
}

/**
 * Gráficos y estadísticas: solo para el administrador de la plataforma. @Public() la saca de la
 * autenticación de restaurantes; PlatformGuard exige el token de administrador.
 */
@Public()
@Controller('plataforma/telemetria')
export class TelemetriaAdminController {
  constructor(private readonly telemetria: TelemetriaService) {}

  @UseGuards(PlatformGuard)
  @Get()
  resumen(@Query() q: ResumenQuery): Promise<TelemetriaResumen> {
    return this.telemetria.resumen(q.dispositivo, q.horas ?? 24);
  }
}

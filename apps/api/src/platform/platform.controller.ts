import {
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  type PlatformAdminDto,
  type PlatformCreateRestaurantResponse,
  type PlatformEnterResponse,
  type PlatformLoginResponse,
  type PlatformOverviewDto,
  type PlatformResetPasswordResponse,
} from '@dogui/shared';
import { Throttle } from '@nestjs/throttler';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { AuthModule } from '../auth/auth.module';
import { Public } from '../auth/decorators';
import { trim } from '../common/dto';
import { RealtimeModule } from '../realtime/realtime.module';
import { CurrentAdmin, type PlatformAdminContext, PlatformGuard } from './platform-auth';
import { PlatformService } from './platform.service';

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
}

class SuspendDto {
  @Transform(trim)
  @IsString()
  @Length(3, 200, { message: 'Escribe el motivo (entre 3 y 200 caracteres).' })
  reason: string;
}

const UUID = new ParseUUIDPipe({ version: '4' });

/**
 * API de la plataforma doGui. @Public() la saca de la autenticación de restaurantes; cada ruta
 * (salvo el ingreso) exige el token de administrador con PlatformGuard.
 */
@Public()
@Controller('plataforma')
export class PlatformController {
  constructor(private readonly platform: PlatformService) {}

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

  @UseGuards(PlatformGuard)
  @Post('restaurantes/:id/reactivar')
  @HttpCode(204)
  reactivate(
    @Param('id', UUID) id: string,
    @CurrentAdmin() admin: PlatformAdminContext,
  ): Promise<void> {
    return this.platform.reactivate(id, admin);
  }
}

@Module({
  imports: [AuthModule, RealtimeModule],
  controllers: [PlatformController],
  providers: [PlatformService, PlatformGuard],
})
export class PlatformModule {}

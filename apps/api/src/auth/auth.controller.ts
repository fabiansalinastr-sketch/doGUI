import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  type AuthUser,
  type LinkDeviceResponse,
  type LoginResponse,
  type MeResponse,
} from '@dogui/shared';
import { AuthService } from './auth.service';
import { CurrentUser, Public, Roles } from './decorators';
import { LinkDeviceDto, LoginDto, PinLoginDto, RefreshDto, SwitchLocalDto } from './dto';
import { TokensService } from './tokens.service';

const AUTH_LIMIT = { default: { limit: 20, ttl: 60_000 } };

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly tokens: TokensService,
  ) {}

  /** Dueño: correo y contraseña. */
  @Public()
  @Throttle(AUTH_LIMIT)
  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto): Promise<LoginResponse> {
    return this.auth.login(dto.email, dto.password, dto.restaurantId);
  }

  /** Empleados en un dispositivo vinculado: PIN de 4 dígitos. */
  @Public()
  @Throttle(AUTH_LIMIT)
  @Post('pin')
  @HttpCode(200)
  pin(@Body() dto: PinLoginDto): Promise<LoginResponse> {
    return this.auth.pinLogin(dto.deviceToken, dto.pin);
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Body() dto: RefreshDto): Promise<LoginResponse> {
    const { tokens, user } = await this.tokens.rotate(dto.refreshToken);
    return { ...tokens, user };
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Body() dto: RefreshDto): Promise<void> {
    await this.tokens.revoke(dto.refreshToken);
  }

  /** Dueño con varios locales: cambia de local sin volver a iniciar sesión. */
  @Roles('DUENO')
  @Throttle(AUTH_LIMIT)
  @Post('switch')
  @HttpCode(200)
  switchLocal(@CurrentUser() user: AuthUser, @Body() dto: SwitchLocalDto): Promise<LoginResponse> {
    return this.auth.switchLocal(user, dto.restaurantId, dto.refreshToken);
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser): Promise<MeResponse> {
    return this.auth.me(user);
  }

  /** El dueño vincula el dispositivo en el que está (tablet de cocina, celular de meseros…). */
  @Roles('DUENO')
  @Post('devices')
  linkDevice(
    @CurrentUser() user: AuthUser,
    @Body() dto: LinkDeviceDto,
  ): Promise<LinkDeviceResponse> {
    return this.auth.linkDevice(user, dto.name);
  }
}

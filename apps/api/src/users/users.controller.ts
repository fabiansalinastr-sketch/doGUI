import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { type AuthUser, type DeleteResult, type UserDto } from '@dogui/shared';
import { CurrentUser, Roles } from '../auth/decorators';
import { CreateUserDto, UpdateUserDto } from './users.dto';
import { UsersService } from './users.service';

const UUID = new ParseUUIDPipe({ version: '4' });

/**
 * Gestión de usuarios. «Eliminar» borra del todo a quien no tiene historial; a quien sí, lo
 * desactiva y lo oculta (el historial lo referencia).
 */
@Roles('DUENO')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  list(): Promise<UserDto[]> {
    return this.users.list();
  }

  @Get(':id')
  get(@Param('id', UUID) id: string): Promise<UserDto> {
    return this.users.get(id);
  }

  @Post()
  create(@Body() dto: CreateUserDto): Promise<UserDto> {
    return this.users.create(dto);
  }

  @Delete(':id')
  remove(@Param('id', UUID) id: string, @CurrentUser() user: AuthUser): Promise<DeleteResult> {
    return this.users.remove(id, user);
  }

  @Post(':id/restore')
  @HttpCode(200)
  restore(@Param('id', UUID) id: string): Promise<UserDto> {
    return this.users.restore(id);
  }

  @Patch(':id')
  update(
    @Param('id', UUID) id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<UserDto> {
    return this.users.update(id, dto, actor);
  }
}

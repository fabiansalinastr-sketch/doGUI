import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { type AuthUser, type UserDto } from '@dogui/shared';
import { CurrentUser, Roles } from '../auth/decorators';
import { CreateUserDto, UpdateUserDto } from './users.dto';
import { UsersService } from './users.service';

const UUID = new ParseUUIDPipe({ version: '4' });

/** Gestión de usuarios. Los usuarios no se borran (el historial los referencia): se desactivan. */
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

  @Patch(':id')
  update(
    @Param('id', UUID) id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<UserDto> {
    return this.users.update(id, dto, actor);
  }
}

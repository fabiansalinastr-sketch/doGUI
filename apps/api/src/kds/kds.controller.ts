import {
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  type AuthUser,
  type KdsStatusResponse,
  type KdsTicketDto,
  type ReadyItemDto,
} from '@dogui/shared';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsIn, IsUUID, ValidateNested } from 'class-validator';
import { CurrentUser, Roles } from '../auth/decorators';
import { KdsService } from './kds.service';

const ITEM_STATUSES = ['PENDIENTE', 'EN_PREPARACION', 'LISTO', 'ENTREGADO', 'CANCELADO'];

class ItemIdsDto {
  @ArrayMinSize(1, { message: 'Elige al menos un plato.' })
  @ArrayMaxSize(100)
  @IsUUID('4', { each: true, message: 'Hay un plato no válido.' })
  itemIds: string[];
}

class StatusDto extends ItemIdsDto {
  @IsIn(['EN_PREPARACION', 'LISTO'], { message: 'Estado no válido.' })
  status: 'EN_PREPARACION' | 'LISTO';
}

class ChangeDto {
  @IsUUID('4')
  itemId: string;

  @IsIn(ITEM_STATUSES)
  from: 'PENDIENTE' | 'EN_PREPARACION' | 'LISTO' | 'ENTREGADO' | 'CANCELADO';

  @IsIn(ITEM_STATUSES)
  to: 'PENDIENTE' | 'EN_PREPARACION' | 'LISTO' | 'ENTREGADO' | 'CANCELADO';
}

class UndoDto {
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ChangeDto)
  changes: ChangeDto[];
}

const UUID = new ParseUUIDPipe({ version: '4' });

@Controller()
export class KdsController {
  constructor(private readonly kds: KdsService) {}

  @Roles('COCINA')
  @Get('kds/stations/:id/tickets')
  tickets(@Param('id', UUID) id: string): Promise<KdsTicketDto[]> {
    return this.kds.tickets(id);
  }

  /** "En preparación" o "Listo" para uno o varios ítems (incluye "todo listo" de una tarjeta). */
  @Roles('COCINA')
  @Post('kds/items/status')
  @HttpCode(200)
  async status(@Body() dto: StatusDto, @CurrentUser() user: AuthUser): Promise<KdsStatusResponse> {
    return { changes: await this.kds.setStatus(dto.itemIds, dto.status, user) };
  }

  @Roles('COCINA')
  @Post('kds/items/undo')
  @HttpCode(200)
  async undo(@Body() dto: UndoDto): Promise<KdsStatusResponse> {
    return { changes: await this.kds.undo(dto.changes) };
  }

  @Roles('MESERO')
  @Get('ready-items')
  ready(): Promise<ReadyItemDto[]> {
    return this.kds.readyItems();
  }

  /** El mesero llevó los platos a la mesa. */
  @Roles('MESERO')
  @Post('order-items/deliver')
  @HttpCode(200)
  async deliver(
    @Body() dto: ItemIdsDto,
    @CurrentUser() user: AuthUser,
  ): Promise<{ delivered: number }> {
    return { delivered: await this.kds.deliver(dto.itemIds, user) };
  }
}

@Module({ controllers: [KdsController], providers: [KdsService], exports: [KdsService] })
export class KdsModule {}

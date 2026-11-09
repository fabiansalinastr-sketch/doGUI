import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import { type AuthUser, type OrderDto, type TableOverviewDto } from '@dogui/shared';
import { type Response } from 'express';
import { CurrentUser, Roles } from '../auth/decorators';
import {
  AddRoundDto,
  CancelItemDto,
  CreateOrderDto,
  MoveOrderDto,
  SetGuestNameDto,
} from './orders.dto';
import { OrdersService } from './orders.service';

const UUID = new ParseUUIDPipe({ version: '4' });

@Controller()
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  /** Mesas con su estado: libre, ocupada o por cobrar. */
  @Roles('MESERO', 'CAJERO')
  @Get('tables/overview')
  overview(): Promise<TableOverviewDto[]> {
    return this.orders.overview();
  }

  /** Pedido abierto de una mesa (204 si está libre). */
  @Roles('MESERO', 'CAJERO')
  @Get('tables/:id/order')
  async tableOrder(
    @Param('id', UUID) id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<OrderDto | undefined> {
    const order = await this.orders.openOrderForTable(id);
    if (!order) res.status(204);
    return order ?? undefined;
  }

  @Roles('MESERO', 'CAJERO')
  @Get('orders/:id')
  detail(@Param('id', UUID) id: string): Promise<OrderDto> {
    return this.orders.detail(id);
  }

  /** Abre la mesa con la primera ronda. 201 si se creó; 200 si ya existía (reintento). */
  @Roles('MESERO')
  @Post('orders')
  async create(
    @Body() dto: CreateOrderDto,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<OrderDto> {
    const { order, created } = await this.orders.create(dto, user);
    res.status(created ? 201 : 200);
    return order;
  }

  /** Agrega una ronda (más platos) a un pedido abierto. */
  @Roles('MESERO')
  @Post('orders/:id/rounds')
  async addRound(
    @Param('id', UUID) id: string,
    @Body() dto: AddRoundDto,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<OrderDto> {
    const { order, created } = await this.orders.addRound(id, dto, user);
    res.status(created ? 201 : 200);
    return order;
  }

  @Roles('MESERO', 'CAJERO')
  @Post('order-items/:id/cancel')
  @HttpCode(200)
  cancel(
    @Param('id', UUID) id: string,
    @Body() dto: CancelItemDto,
    @CurrentUser() user: AuthUser,
  ): Promise<OrderDto> {
    return this.orders.cancelItem(id, dto.reason, user);
  }

  @Roles('MESERO', 'CAJERO')
  @Post('orders/:id/move')
  @HttpCode(200)
  move(@Param('id', UUID) id: string, @Body() dto: MoveOrderDto): Promise<OrderDto> {
    return this.orders.move(id, dto.tableId);
  }

  /** A nombre de quién está la mesa. */
  @Roles('MESERO', 'CAJERO')
  @Post('orders/:id/guest-name')
  @HttpCode(200)
  setGuestName(@Param('id', UUID) id: string, @Body() dto: SetGuestNameDto): Promise<OrderDto> {
    return this.orders.setGuestName(id, dto.guestName);
  }

  @Roles('MESERO')
  @Post('orders/:id/request-bill')
  @HttpCode(200)
  requestBill(@Param('id', UUID) id: string): Promise<OrderDto> {
    return this.orders.requestBill(id);
  }

  @Roles('MESERO', 'CAJERO')
  @Post('orders/:id/close-empty')
  @HttpCode(200)
  closeEmpty(@Param('id', UUID) id: string): Promise<OrderDto> {
    return this.orders.closeEmpty(id);
  }
}

import {
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  type AuthUser,
  type BarcodeLookupDto,
  type InventorySummaryDto,
  type KardexDto,
  type ProductDto,
} from '@dogui/shared';
import { CurrentUser, Roles } from '../auth/decorators';
import {
  CreateProductDto,
  StockAdjustDto,
  StockEntryDto,
  UpdateProductDto,
  UpdateVariantDto,
} from './inventory.dto';
import { InventoryService } from './inventory.service';

const UUID = new ParseUUIDPipe({ version: '4' });

/** Inventario de la tienda: lo maneja el dueño; caja puede ver productos y buscar por código. */
@Controller()
export class InventoryController {
  constructor(private readonly inv: InventoryService) {}

  @Roles('CAJERO', 'VENDEDOR')
  @Get('products')
  list(@Query('q') q?: string, @Query('archivados') archived?: string): Promise<ProductDto[]> {
    return this.inv.list(typeof q === 'string' ? q.slice(0, 80) : undefined, archived === '1');
  }

  @Roles('DUENO')
  @Get('products/:id')
  get(@Param('id', UUID) id: string): Promise<ProductDto> {
    return this.inv.get(id);
  }

  @Roles('DUENO')
  @Post('products')
  create(@Body() dto: CreateProductDto): Promise<ProductDto> {
    return this.inv.create(dto);
  }

  @Roles('DUENO')
  @Patch('products/:id')
  update(@Param('id', UUID) id: string, @Body() dto: UpdateProductDto): Promise<ProductDto> {
    return this.inv.update(id, dto);
  }

  @Roles('DUENO')
  @Post('products/:id/archive')
  @HttpCode(200)
  archive(@Param('id', UUID) id: string): Promise<ProductDto> {
    return this.inv.setArchived(id, true);
  }

  @Roles('DUENO')
  @Post('products/:id/restore')
  @HttpCode(200)
  restore(@Param('id', UUID) id: string): Promise<ProductDto> {
    return this.inv.setArchived(id, false);
  }

  @Roles('DUENO')
  @Patch('variants/:id')
  updateVariant(@Param('id', UUID) id: string, @Body() dto: UpdateVariantDto): Promise<ProductDto> {
    return this.inv.updateVariant(id, dto);
  }

  @Roles('DUENO')
  @Get('variants/:id/kardex')
  kardex(@Param('id', UUID) id: string): Promise<KardexDto> {
    return this.inv.kardex(id);
  }

  @Roles('CAJERO', 'VENDEDOR')
  @Get('variants/codigo/:code')
  byBarcode(@Param('code') code: string): Promise<BarcodeLookupDto> {
    return this.inv.byBarcode(code.slice(0, 32));
  }

  @Roles('DUENO')
  @Post('stock/entries')
  @HttpCode(200)
  entry(
    @Body() dto: StockEntryDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<{ units: number; lines: number }> {
    return this.inv.entry(dto, actor);
  }

  @Roles('DUENO')
  @Post('stock/adjust')
  @HttpCode(200)
  adjust(@Body() dto: StockAdjustDto, @CurrentUser() actor: AuthUser): Promise<ProductDto> {
    return this.inv.adjust(dto, actor);
  }

  @Roles('DUENO')
  @Get('inventory/summary')
  summary(): Promise<InventorySummaryDto> {
    return this.inv.summary();
  }
}

@Module({ controllers: [InventoryController], providers: [InventoryService] })
export class InventoryModule {}

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseBoolPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  type CategoryDto,
  type DishDto,
  type MenuResponse,
  type StationDto,
  type PopularDishesResponse,
  type DeleteResult,
} from '@dogui/shared';
import { Roles } from '../auth/decorators';
import { ReorderDto } from '../common/dto';
import {
  AvailabilityDto,
  CreateCategoryDto,
  CreateDishDto,
  CreateStationDto,
  UpdateCategoryDto,
  UpdateDishDto,
  UpdateStationDto,
} from './menu.dto';
import { MenuService } from './menu.service';

const UUID = new ParseUUIDPipe({ version: '4' });

@Controller()
export class MenuController {
  constructor(private readonly menu: MenuService) {}

  /** Menú vigente (cualquier usuario autenticado del restaurante). */
  @Get('menu')
  getMenu(): Promise<MenuResponse> {
    return this.menu.menu();
  }

  @Get('menu/popular')
  popular(): Promise<PopularDishesResponse> {
    return this.menu.popular();
  }

  // Estaciones
  @Get('stations')
  stations(): Promise<StationDto[]> {
    return this.menu.stations();
  }

  @Roles('DUENO')
  @Post('stations')
  createStation(@Body() dto: CreateStationDto): Promise<StationDto> {
    return this.menu.createStation(dto);
  }

  @Roles('DUENO')
  @Post('stations/reorder')
  @HttpCode(200)
  reorderStations(@Body() dto: ReorderDto): Promise<StationDto[]> {
    return this.menu.reorderStations(dto.ids);
  }

  @Roles('DUENO')
  @Patch('stations/:id')
  updateStation(@Param('id', UUID) id: string, @Body() dto: UpdateStationDto): Promise<StationDto> {
    return this.menu.updateStation(id, dto);
  }

  // Categorías
  @Roles('DUENO')
  @Get('categories')
  categories(): Promise<CategoryDto[]> {
    return this.menu.categories();
  }

  @Roles('DUENO')
  @Post('categories')
  createCategory(@Body() dto: CreateCategoryDto): Promise<CategoryDto> {
    return this.menu.createCategory(dto);
  }

  @Roles('DUENO')
  @Post('categories/reorder')
  @HttpCode(200)
  reorderCategories(@Body() dto: ReorderDto): Promise<CategoryDto[]> {
    return this.menu.reorderCategories(dto.ids);
  }

  @Roles('DUENO')
  @Patch('categories/:id')
  updateCategory(
    @Param('id', UUID) id: string,
    @Body() dto: UpdateCategoryDto,
  ): Promise<CategoryDto> {
    return this.menu.updateCategory(id, dto);
  }

  // Platos
  @Roles('DUENO')
  @Get('dishes')
  dishes(
    @Query('archivados', new ParseBoolPipe({ optional: true })) archived?: boolean,
  ): Promise<DishDto[]> {
    return this.menu.dishes(archived ?? false);
  }

  @Roles('DUENO')
  @Post('dishes')
  createDish(@Body() dto: CreateDishDto): Promise<DishDto> {
    return this.menu.createDish(dto);
  }

  @Roles('DUENO')
  @Post('dishes/reorder')
  @HttpCode(200)
  reorderDishes(@Body() dto: ReorderDto): Promise<DishDto[]> {
    return this.menu.reorderDishes(dto.ids);
  }

  @Roles('DUENO')
  @Patch('dishes/:id')
  updateDish(@Param('id', UUID) id: string, @Body() dto: UpdateDishDto): Promise<DishDto> {
    return this.menu.updateDish(id, dto);
  }

  /** Disponible / agotado: dueño y cocina. */
  @Roles('DUENO', 'COCINA')
  @Patch('dishes/:id/availability')
  availability(@Param('id', UUID) id: string, @Body() dto: AvailabilityDto): Promise<DishDto> {
    return this.menu.setAvailability(id, dto.available);
  }

  @Roles('DUENO')
  @Delete('dishes/:id')
  @HttpCode(204)
  archive(@Param('id', UUID) id: string): Promise<void> {
    return this.menu.archiveDish(id);
  }

  @Roles('DUENO')
  @Post('dishes/:id/delete')
  @HttpCode(200)
  deleteDish(@Param('id', UUID) id: string): Promise<DeleteResult> {
    return this.menu.deleteDish(id);
  }

  @Roles('DUENO')
  @Post('dishes/:id/undelete')
  @HttpCode(200)
  undeleteDish(@Param('id', UUID) id: string): Promise<DishDto> {
    return this.menu.undeleteDish(id);
  }

  @Roles('DUENO')
  @Post('dishes/:id/restore')
  @HttpCode(200)
  restore(@Param('id', UUID) id: string): Promise<DishDto> {
    return this.menu.restoreDish(id);
  }
}

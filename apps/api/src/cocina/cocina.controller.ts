import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import {
  INGREDIENT_UNITS,
  type AuthUser,
  type DishCostDto,
  type IngredientDto,
  type IngredientMovementDto,
  type KitchenSettingsDto,
  type IngredientPurchasesDto,
  type IngredientUnit,
} from '@dogui/shared';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { CurrentUser, Roles } from '../auth/decorators';
import { trim } from '../common/dto';
import { CocinaService } from './cocina.service';

const MAX_CENTS = 10_000_000;

class CreateIngredientDto {
  @Transform(trim)
  @IsString({ message: 'El nombre es obligatorio.' })
  @MinLength(1, { message: 'El nombre es obligatorio.' })
  @MaxLength(80)
  name!: string;

  @IsIn(INGREDIENT_UNITS, { message: 'Elige la unidad.' })
  unit!: IngredientUnit;

  @IsOptional()
  @IsInt({ message: 'El precio no es válido.' })
  @Min(0)
  @Max(MAX_CENTS, { message: 'El precio es demasiado alto.' })
  costPerBigUnitCents?: number;
}

class UpdateIngredientDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'El nombre es obligatorio.' })
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsInt({ message: 'El precio no es válido.' })
  @Min(0)
  @Max(MAX_CENTS, { message: 'El precio es demasiado alto.' })
  costPerBigUnitCents?: number;

  /** null quita el aviso. */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsNumber({}, { message: 'El mínimo no es válido.' })
  @Min(0)
  @Max(100_000_000)
  minStock?: number | null;
}

class SettingsDto {
  @IsBoolean()
  stockEnabled!: boolean;
}

class AdjustDto {
  @IsNumber({}, { message: 'La cantidad no es válida.' })
  @Min(-100_000_000)
  @Max(100_000_000)
  stock!: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  note?: string;
}

class RecipeLineDto {
  @IsUUID()
  ingredientId!: string;

  @IsNumber({}, { message: 'La cantidad no es válida.' })
  @Min(0.001, { message: 'La cantidad debe ser mayor que cero.' })
  @Max(1_000_000)
  quantity!: number;
}

class RecipeDto {
  @IsArray()
  @ArrayMaxSize(60)
  @ValidateNested({ each: true })
  @Type(() => RecipeLineDto)
  items!: RecipeLineDto[];
}

class PurchaseDto {
  @IsUUID()
  ingredientId!: string;

  @IsNumber({}, { message: 'La cantidad no es válida.' })
  @Min(0.001, { message: 'La cantidad debe ser mayor que cero.' })
  @Max(100_000_000)
  quantity!: number;

  @IsInt({ message: 'El valor no es válido.' })
  @Min(0)
  @Max(MAX_CENTS, { message: 'El valor es demasiado alto.' })
  totalCents!: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(80)
  supplier?: string;
}

const UUID = new ParseUUIDPipe({ version: '4' });

/** Inventario de cocina: solo el dueño (costos y márgenes del negocio). */
@Controller('kitchen')
@Roles('DUENO')
export class CocinaController {
  constructor(private readonly cocina: CocinaService) {}

  @Get('ingredients')
  ingredients(): Promise<IngredientDto[]> {
    return this.cocina.ingredients();
  }

  @Post('ingredients')
  create(@Body() dto: CreateIngredientDto): Promise<IngredientDto> {
    return this.cocina.createIngredient(dto);
  }

  @Patch('ingredients/:id')
  update(@Param('id', UUID) id: string, @Body() dto: UpdateIngredientDto): Promise<IngredientDto> {
    return this.cocina.updateIngredient(id, dto);
  }

  @Delete('ingredients/:id')
  remove(@Param('id', UUID) id: string): Promise<{ result: 'BORRADO' | 'ARCHIVADO' }> {
    return this.cocina.removeIngredient(id);
  }

  @Get('settings')
  settings(): Promise<KitchenSettingsDto> {
    return this.cocina.settings();
  }

  @Put('settings')
  setSettings(@Body() dto: SettingsDto): Promise<KitchenSettingsDto> {
    return this.cocina.setStockEnabled(dto.stockEnabled);
  }

  @Post('ingredients/:id/adjust')
  @HttpCode(200)
  adjust(
    @Param('id', UUID) id: string,
    @Body() dto: AdjustDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<IngredientDto> {
    return this.cocina.adjust(id, dto, actor);
  }

  @Get('ingredients/:id/movements')
  movements(@Param('id', UUID) id: string): Promise<IngredientMovementDto[]> {
    return this.cocina.movements(id);
  }

  @Get('dishes')
  dishes(): Promise<DishCostDto[]> {
    return this.cocina.dishCosts();
  }

  @Put('dishes/:id/recipe')
  recipe(@Param('id', UUID) id: string, @Body() dto: RecipeDto): Promise<DishCostDto> {
    return this.cocina.setRecipe(id, dto.items);
  }

  @Get('purchases')
  purchases(): Promise<IngredientPurchasesDto> {
    return this.cocina.purchases();
  }

  @Post('purchases')
  @HttpCode(201)
  purchase(
    @Body() dto: PurchaseDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<IngredientPurchasesDto> {
    return this.cocina.addPurchase(dto, actor);
  }
}

@Module({ controllers: [CocinaController], providers: [CocinaService] })
export class CocinaModule {}

import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  AppTheme,
  CartaStyle,
  HEX_COLOR_RE,
  QrMode,
  type RestaurantSettingsDto,
  SocketEvents,
  type TableDto,
  TaxRegime,
} from '@dogui/shared';
import { type DiningTable, type Restaurant } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { Roles } from '../auth/decorators';
import { ReorderDto, trim } from '../common/dto';
import { withUniqueName } from '../common/prisma-errors';
import { IsRucEc, IsTelefonoEc } from '../common/validators';
import { CreateTableDto, IsPhotoUrl, UpdateTableDto } from '../menu/menu.dto';
import { RealtimeService } from '../realtime/realtime.service';
import { requireRestaurantId } from '../tenancy/tenant-context';
import { TenantPrismaService } from '../tenancy/tenant-prisma.service';

// ─────────────────────────── Configuración ───────────────────────────

const emptyToNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;

export class UpdateSettingsDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(2, 80, { message: 'El nombre debe tener entre 2 y 80 caracteres.' })
  name?: string;

  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(120)
  legalName?: string | null;

  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @IsRucEc()
  ruc?: string | null;

  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(200)
  address?: string | null;

  @IsOptional()
  @Transform(emptyToNull)
  @ValidateIf((_, v) => v !== null)
  @IsTelefonoEc()
  phone?: string | null;

  @IsOptional()
  @IsInt({ message: 'El IVA debe ser un número entero de puntos básicos.' })
  @Min(0)
  @Max(10_000, { message: 'El IVA no puede superar el 100 %.' })
  ivaRateBp?: number;

  @IsOptional()
  @IsBoolean()
  pricesIncludeIva?: boolean;

  @IsOptional()
  @IsBoolean()
  serviceEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  serviceOnTakeaway?: boolean;

  @IsOptional()
  @IsInt({ message: 'El servicio debe ser un número entero de puntos básicos.' })
  @Min(0)
  @Max(10_000, { message: 'El servicio no puede superar el 100 %.' })
  serviceRateBp?: number;

  @IsOptional()
  @IsInt({ message: 'Los minutos de alerta deben ser un número entero.' })
  @Min(1, { message: 'La alerta debe ser de al menos 1 minuto.' })
  @Max(180, { message: 'La alerta no puede superar 180 minutos.' })
  kitchenAlertMinutes?: number;

  @IsOptional()
  @IsInt({ message: 'Los minutos deben ser un número entero.' })
  @Min(0, { message: 'Usa 0 para no cerrar nunca la sesión.' })
  @Max(120, { message: 'Máximo 120 minutos.' })
  autoLockMinutes?: number;

  @IsOptional()
  @IsIn(Object.values(QrMode), { message: 'Modo de la carta QR no válido.' })
  qrMode?: QrMode;

  @IsOptional()
  @IsBoolean({ message: 'Indica si el cliente puede escribir indicaciones (sí o no).' })
  cartaNotes?: boolean;

  @IsOptional()
  @IsBoolean({ message: 'Indica si se muestra el juego en la carta (sí o no).' })
  cartaGame?: boolean;

  @IsOptional()
  @IsIn(Object.values(CartaStyle), { message: 'Estilo de la carta no válido.' })
  cartaStyle?: CartaStyle;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Matches(HEX_COLOR_RE, { message: 'El color debe ser como #d4692b.' })
  cartaColor?: string | null;

  @IsOptional()
  @IsIn(Object.values(AppTheme), { message: 'Estilo de las pantallas no válido.' })
  appTheme?: AppTheme;

  @IsOptional()
  @IsBoolean({ message: 'Indica si las pantallas usan el color de la marca (sí o no).' })
  appBrand?: boolean;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsPhotoUrl()
  @MaxLength(500)
  logoUrl?: string | null;

  @IsOptional()
  @IsIn(Object.values(TaxRegime), { message: 'Régimen tributario no válido.' })
  taxRegime?: TaxRegime;

  @IsOptional()
  @IsBoolean({ message: 'Indica si está obligado a llevar contabilidad (sí o no).' })
  keepsAccounting?: boolean;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Transform(trim)
  @IsString()
  @MaxLength(20, { message: 'El número de resolución es muy largo.' })
  specialTaxpayer?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Transform(trim)
  @IsString()
  @MaxLength(200, { message: 'La dirección es muy larga.' })
  mainAddress?: string | null;

  @IsOptional()
  @IsInt({ message: 'El límite debe estar en centavos (número entero).' })
  @Min(0)
  @Max(1_000_000_00)
  consumidorFinalLimitCents?: number;
}

function toSettings(r: Restaurant): RestaurantSettingsDto {
  return {
    name: r.name,
    legalName: r.legalName,
    ruc: r.ruc,
    address: r.address,
    phone: r.phone,
    ivaRateBp: r.ivaRateBp,
    pricesIncludeIva: r.pricesIncludeIva,
    serviceEnabled: r.serviceEnabled,
    serviceOnTakeaway: r.serviceOnTakeaway,
    serviceRateBp: r.serviceRateBp,
    kitchenAlertMinutes: r.kitchenAlertMinutes,
    autoLockMinutes: r.autoLockMinutes,
    consumidorFinalLimitCents: r.consumidorFinalLimitCents,
    qrMode: r.qrMode as RestaurantSettingsDto['qrMode'],
    cartaNotes: r.cartaNotes,
    cartaGame: r.cartaGame,
    cartaStyle: r.cartaStyle,
    cartaColor: r.cartaColor,
    logoUrl: r.logoUrl,
    appTheme: r.appTheme,
    appBrand: r.appBrand,
    taxRegime: r.taxRegime as TaxRegime,
    keepsAccounting: r.keepsAccounting,
    specialTaxpayer: r.specialTaxpayer,
    mainAddress: r.mainAddress,
  };
}

// ─────────────────────────── Mesas ───────────────────────────

function toTableDto(t: DiningTable): TableDto {
  return { id: t.id, name: t.name, capacity: t.capacity, sortOrder: t.sortOrder, active: t.active };
}

@Injectable()
export class RestaurantService {
  constructor(
    private readonly tp: TenantPrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  async settings(): Promise<RestaurantSettingsDto> {
    const r = await this.tp.db.restaurant.findFirst();
    if (!r) throw new NotFoundException('No se encontró el restaurante.');
    return toSettings(r);
  }

  async updateSettings(dto: UpdateSettingsDto): Promise<RestaurantSettingsDto> {
    const r = await this.tp.db.restaurant.update({
      where: { id: requireRestaurantId() },
      data: dto,
    });
    this.realtime.toRestaurant(SocketEvents.SETTINGS_CHANGED);
    return toSettings(r);
  }

  async tables(): Promise<TableDto[]> {
    // Las mesas internas de "para llevar" no se administran ni aparecen como destino.
    const rows = await this.tp.db.diningTable.findMany({
      where: { kind: 'MESA' },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return rows.map(toTableDto);
  }

  async createTable(dto: CreateTableDto): Promise<TableDto> {
    const sortOrder = (await this.tp.db.diningTable.count({ where: { kind: 'MESA' } })) + 1;
    const t = await withUniqueName(
      () =>
        this.tp.db.diningTable.create({
          data: { restaurantId: requireRestaurantId(), ...dto, sortOrder },
        }),
      'Ya existe una mesa con ese nombre.',
    );
    this.realtime.toRestaurant(SocketEvents.TABLES_CHANGED);
    return toTableDto(t);
  }

  async updateTable(id: string, dto: UpdateTableDto): Promise<TableDto> {
    const current = await this.tp.db.diningTable.findUnique({ where: { id } });
    if (!current || current.kind !== 'MESA') throw new NotFoundException('No se encontró la mesa.');
    if (dto.active === false && current.active) {
      const open = await this.tp.db.order.count({
        where: { tableId: id, status: { not: 'CERRADO' } },
      });
      if (open > 0)
        throw new ConflictException(
          'La mesa tiene un pedido abierto. Ciérralo antes de desactivarla.',
        );
    }
    const t = await withUniqueName(
      () => this.tp.db.diningTable.update({ where: { id }, data: dto }),
      'Ya existe una mesa con ese nombre.',
    );
    this.realtime.toRestaurant(SocketEvents.TABLES_CHANGED);
    return toTableDto(t);
  }

  async reorderTables(ids: string[]): Promise<TableDto[]> {
    const found = await this.tp.db.diningTable.count({ where: { id: { in: ids }, kind: 'MESA' } });
    if (found !== ids.length)
      throw new BadRequestException('La lista incluye mesas que no existen.');
    await this.tp.db.$transaction(
      ids.map((id, i) =>
        this.tp.db.diningTable.update({ where: { id }, data: { sortOrder: i + 1 } }),
      ),
    );
    this.realtime.toRestaurant(SocketEvents.TABLES_CHANGED);
    return this.tables();
  }
}

const UUID = new ParseUUIDPipe({ version: '4' });

@Controller()
export class RestaurantController {
  constructor(private readonly svc: RestaurantService) {}

  @Roles('DUENO')
  @Get('restaurant/settings')
  settings(): Promise<RestaurantSettingsDto> {
    return this.svc.settings();
  }

  @Roles('DUENO')
  @Patch('restaurant/settings')
  updateSettings(@Body() dto: UpdateSettingsDto): Promise<RestaurantSettingsDto> {
    return this.svc.updateSettings(dto);
  }

  @Get('tables')
  tables(): Promise<TableDto[]> {
    return this.svc.tables();
  }

  @Roles('DUENO')
  @Post('tables')
  createTable(@Body() dto: CreateTableDto): Promise<TableDto> {
    return this.svc.createTable(dto);
  }

  @Roles('DUENO')
  @Post('tables/reorder')
  @HttpCode(200)
  reorderTables(@Body() dto: ReorderDto): Promise<TableDto[]> {
    return this.svc.reorderTables(dto.ids);
  }

  @Roles('DUENO')
  @Patch('tables/:id')
  updateTable(@Param('id', UUID) id: string, @Body() dto: UpdateTableDto): Promise<TableDto> {
    return this.svc.updateTable(id, dto);
  }
}

@Module({
  controllers: [RestaurantController],
  providers: [RestaurantService],
})
export class RestaurantModule {}

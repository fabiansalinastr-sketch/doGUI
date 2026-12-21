import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from './auth/auth.module';
import { validateEnv } from './config/env';
import { DomainEventsModule } from './events/domain-events.service';
import { CashModule } from './cash/cash.controller';
import { HealthModule } from './health/health.module';
import { KdsModule } from './kds/kds.controller';
import { MenuModule } from './menu/menu.module';
import { OrdersModule } from './orders/orders.module';
import { PrismaModule } from './prisma/prisma.module';
import { PushModule } from './push/push.module';
import { RealtimeModule } from './realtime/realtime.module';
import { CartaModule } from './carta/carta.controller';
import { InventoryModule } from './inventory/inventory.controller';
import { SalesModule } from './sales/sales.controller';
import { TiendaOnlineModule } from './tienda-online/tienda-online.controller';
import { DeliveryModule } from './delivery/delivery.controller';
import { WebOrdersModule } from './web-orders/web-orders.controller';
import { TelemetriaModule } from './telemetria/telemetria.module';
import { MediaModule } from './media/media.controller';
import { PlatformModule } from './platform/platform.controller';
import { ReportsModule } from './reports/reports.controller';
import { RestaurantModule } from './restaurant/restaurant.module';
import { SriModule } from './sri/sri.controller';
import { CocinaModule } from './cocina/cocina.controller';
import { TenancyModule } from './tenancy/tenancy.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // En local se lee el .env de la raíz del monorepo; en Docker llegan como variables de entorno.
      envFilePath: ['../../.env', '.env'],
      validate: validateEnv,
    }),
    PrismaModule,
    TenancyModule,
    SriModule,
    DomainEventsModule,
    PushModule,
    AuthModule,
    RealtimeModule,
    HealthModule,
    UsersModule,
    MenuModule,
    RestaurantModule,
    OrdersModule,
    KdsModule,
    CashModule,
    ReportsModule,
    PlatformModule,
    MediaModule,
    CartaModule,
    InventoryModule,
    SalesModule,
    TiendaOnlineModule,
    DeliveryModule,
    WebOrdersModule,
    TelemetriaModule,
    CocinaModule,
  ],
})
export class AppModule {}

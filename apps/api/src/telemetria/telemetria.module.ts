import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PlatformGuard } from '../platform/platform-auth';
import { TelemetriaAdminController, TelemetriaIngestController } from './telemetria.controller';
import { TelemetriaService } from './telemetria.service';

/** Monitor de transformador. Módulo aislado: ver docs/telemetria.md para quitarlo. */
@Module({
  imports: [AuthModule], // aporta JwtService al PlatformGuard
  controllers: [TelemetriaIngestController, TelemetriaAdminController],
  providers: [TelemetriaService, PlatformGuard],
})
export class TelemetriaModule {}

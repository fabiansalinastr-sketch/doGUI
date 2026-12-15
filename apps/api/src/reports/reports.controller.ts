import { Controller, Get, Module, Query } from '@nestjs/common';
import {
  type AuthUser,
  type ConsolidatedReportDto,
  type DeliveryReportDto,
  type KitchenReportDto,
  type LiveReportDto,
  type PeriodReportDto,
} from '@dogui/shared';
import { IsString, Matches } from 'class-validator';
import { AuthModule } from '../auth/auth.module';
import { CurrentUser, Roles } from '../auth/decorators';
import { ConsolidatedService } from './consolidated.service';
import { ReportsService } from './reports.service';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

class PeriodQuery {
  @IsString()
  @Matches(DATE, { message: 'La fecha inicial debe tener el formato AAAA-MM-DD.' })
  from: string;

  @IsString()
  @Matches(DATE, { message: 'La fecha final debe tener el formato AAAA-MM-DD.' })
  to: string;
}

/** Panel del dueño: solo DUENO (no caja ni meseros). */
@Roles('DUENO')
@Controller('reports')
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly consolidated: ConsolidatedService,
  ) {}

  /** Todos los locales de la cuenta del dueño (solo si entró con su correo y contraseña). */
  @Get('consolidated')
  consolidatedReport(
    @CurrentUser() user: AuthUser,
    @Query() q: PeriodQuery,
  ): Promise<ConsolidatedReportDto> {
    return this.consolidated.report(user, { from: q.from, to: q.to });
  }

  @Get('live')
  live(): Promise<LiveReportDto> {
    return this.reports.live();
  }

  @Get('delivery')
  delivery(@Query() q: PeriodQuery): Promise<DeliveryReportDto> {
    return this.reports.delivery({ from: q.from, to: q.to });
  }

  @Get('kitchen')
  kitchen(@Query() q: PeriodQuery): Promise<KitchenReportDto> {
    return this.reports.kitchen({ from: q.from, to: q.to });
  }

  @Get('period')
  period(@Query() q: PeriodQuery): Promise<PeriodReportDto> {
    return this.reports.period({ from: q.from, to: q.to });
  }
}

@Module({
  imports: [AuthModule],
  controllers: [ReportsController],
  providers: [ReportsService, ConsolidatedService],
})
export class ReportsModule {}

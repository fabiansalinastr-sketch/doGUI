import {
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
} from '@nestjs/common';
import { type DeviceDto } from '@dogui/shared';
import { TenantPrismaService } from '../tenancy/tenant-prisma.service';
import { Roles } from './decorators';
import { TokensService } from './tokens.service';

@Roles('DUENO')
@Controller('devices')
export class DevicesController {
  constructor(
    private readonly tp: TenantPrismaService,
    private readonly tokens: TokensService,
  ) {}

  @Get()
  async list(): Promise<DeviceDto[]> {
    const devices = await this.tp.db.device.findMany({
      orderBy: [{ revokedAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'desc' }],
      include: { linkedBy: { select: { name: true } } },
    });
    return devices.map((d) => ({
      id: d.id,
      name: d.name,
      linkedBy: d.linkedBy.name,
      lastSeenAt: d.lastSeenAt?.toISOString() ?? null,
      revokedAt: d.revokedAt?.toISOString() ?? null,
      createdAt: d.createdAt.toISOString(),
    }));
  }

  /** Desvincula el dispositivo y cierra todas las sesiones abiertas en él. */
  @Delete(':id')
  @HttpCode(204)
  async revoke(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string): Promise<void> {
    const { count } = await this.tp.db.device.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count === 0) {
      const exists = await this.tp.db.device.count({ where: { id } });
      if (!exists) throw new NotFoundException('No se encontró el dispositivo.');
    }
    await this.tokens.revokeAllForDevice(id);
  }
}

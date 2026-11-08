import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { type HealthResponse } from '@dogui/shared';
import { Public } from '../auth/decorators';
import { PrismaService } from '../prisma/prisma.service';

@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async check(): Promise<HealthResponse> {
    const db = await this.prisma.ping();
    if (!db) throw new ServiceUnavailableException('La base de datos no responde.');
    return {
      status: 'ok',
      service: 'dogui-api',
      version: process.env.npm_package_version ?? '0.1.0',
      db: 'ok',
      time: new Date().toISOString(),
    };
  }
}

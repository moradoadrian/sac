import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PlatformAdminOnly, Public } from './common/decorators/auth.decorators';
import { PrismaService } from './common/prisma/prisma.service';
import { ApiMetricsService } from './common/observability/api-metrics.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly metrics: ApiMetricsService,
  ) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Liveness check: verifica que el proceso SAC API responde' })
  check() {
    return {
      status: 'ok',
      service: 'sac-api',
      timestamp: new Date().toISOString(),
    };
  }

  @Public()
  @Get('ready')
  @ApiOperation({
    summary: 'Readiness check: verifica conectividad activa con PostgreSQL (Neon)',
  })
  async readiness() {
    const startedAt = Date.now();
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return {
        status: 'ready',
        service: 'sac-api',
        database: 'up',
        dbLatencyMs: Date.now() - startedAt,
        timestamp: new Date().toISOString(),
      };
    } catch {
      throw new ServiceUnavailableException({
        status: 'not_ready',
        service: 'sac-api',
        database: 'down',
        timestamp: new Date().toISOString(),
      });
    }
  }

  @PlatformAdminOnly()
  @Get('metrics')
  @ApiOperation({
    summary: 'Métricas operativas del proceso API (exclusivo SUPERADMIN)',
  })
  getMetrics() {
    return {
      service: 'sac-api',
      timestamp: new Date().toISOString(),
      ...this.metrics.getSnapshot(),
    };
  }
}

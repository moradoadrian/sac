import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from './common/decorators/auth.decorators';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  @Public()
  @Get()
  @ApiOperation({ summary: 'Verifica el estado del servicio SAC API' })
  check() {
    return {
      status: 'ok',
      service: 'sac-api',
      timestamp: new Date().toISOString(),
    };
  }
}

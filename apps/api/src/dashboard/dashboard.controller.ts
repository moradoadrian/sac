import { Controller, Get } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PermissionCode } from '@sac/shared-types';
import { CurrentUser, RequirePermissions } from '../common/decorators/auth.decorators';
import { RequestUser } from '../common/interfaces/request-user.interface';
import { DashboardService } from './dashboard.service';

@ApiTags('Dashboard')
@ApiCookieAuth('sac_access_token')
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('summary')
  @RequirePermissions(PermissionCode.DASHBOARD_READ)
  @ApiOperation({ summary: 'Obtiene métricas reales del residencial activo o de la plataforma global' })
  getSummary(@CurrentUser() actor: RequestUser) {
    return this.dashboardService.getSummary(actor);
  }
}

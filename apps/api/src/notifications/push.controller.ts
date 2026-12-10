import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { PermissionCode } from '@sac/shared-types';
import {
  CurrentUser,
  RequirePermissions,
  RequireTenant,
} from '../common/decorators/auth.decorators';
import { RequestUser } from '../common/interfaces/request-user.interface';
import { RegisterPushSubscriptionDto, RevokePushEndpointDto } from './dto/push.dto';
import { WebPushService } from './web-push.service';

@ApiTags('Web Push')
@ApiCookieAuth('sac_access_token')
@Controller('push')
export class PushController {
  constructor(private readonly webPushService: WebPushService) {}

  @Get('config')
  @RequirePermissions(PermissionCode.NOTIFICATIONS_READ)
  @ApiOperation({
    summary: 'Obtener configuración pública VAPID para suscripción Web Push (nunca expone clave privada)',
  })
  getPublicConfig() {
    return this.webPushService.getPublicConfig();
  }

  @Get('subscriptions')
  @RequireTenant()
  @RequirePermissions(PermissionCode.NOTIFICATIONS_READ)
  @ApiOperation({
    summary: 'Listar suscripciones Web Push activas del usuario autenticado en el residencial activo',
  })
  listSubscriptions(@CurrentUser() actor: RequestUser) {
    return this.webPushService.listUserSubscriptions(actor);
  }

  @Post('subscriptions')
  @RequireTenant()
  @RequirePermissions(PermissionCode.NOTIFICATIONS_UPDATE)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Registrar o reactivar una suscripción Web Push para el usuario autenticado',
  })
  registerSubscription(
    @Body() dto: RegisterPushSubscriptionDto,
    @Headers('user-agent') userAgent: string | undefined,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.webPushService.registerSubscription(dto, actor, userAgent);
  }

  @Post('subscriptions/revoke-endpoint')
  @RequireTenant()
  @RequirePermissions(PermissionCode.NOTIFICATIONS_UPDATE)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Revocar la suscripción Web Push del dispositivo actual mediante su endpoint',
  })
  revokeByEndpoint(@Body() dto: RevokePushEndpointDto, @CurrentUser() actor: RequestUser) {
    return this.webPushService.revokeByEndpoint(dto.endpoint, actor);
  }

  @Delete('subscriptions/:id')
  @RequireTenant()
  @RequirePermissions(PermissionCode.NOTIFICATIONS_UPDATE)
  @ApiOperation({ summary: 'Revocar una suscripción Web Push propia por identificador' })
  revokeSubscription(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.webPushService.revokeSubscription(id, actor);
  }
}

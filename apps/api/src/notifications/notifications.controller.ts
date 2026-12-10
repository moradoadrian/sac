import { Controller, Get, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PermissionCode } from '@sac/shared-types';
import {
  CurrentUser,
  RequirePermissions,
  RequireTenant,
} from '../common/decorators/auth.decorators';
import { RequestUser } from '../common/interfaces/request-user.interface';
import { QueryNotificationsDto } from './dto/notifications.dto';
import { NotificationsService } from './notifications.service';

@ApiTags('Notifications')
@ApiCookieAuth('sac_access_token')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  @RequireTenant()
  @RequirePermissions(PermissionCode.NOTIFICATIONS_READ)
  @ApiOperation({
    summary: 'Listar notificaciones persistentes del usuario autenticado en el residencial activo',
  })
  list(@Query() query: QueryNotificationsDto, @CurrentUser() actor: RequestUser) {
    return this.notificationsService.listForUser(query, actor);
  }

  @Get('unread-count')
  @RequireTenant()
  @RequirePermissions(PermissionCode.NOTIFICATIONS_READ)
  @ApiOperation({ summary: 'Consultar cantidad de notificaciones no leídas del usuario autenticado' })
  unreadCount(@CurrentUser() actor: RequestUser) {
    return this.notificationsService.getUnreadCount(actor);
  }

  @Patch('read-all')
  @RequireTenant()
  @RequirePermissions(PermissionCode.NOTIFICATIONS_UPDATE)
  @ApiOperation({
    summary: 'Marcar como leídas todas las notificaciones propias en el residencial activo',
  })
  markAllAsRead(@CurrentUser() actor: RequestUser) {
    return this.notificationsService.markAllAsRead(actor);
  }

  @Patch(':id/read')
  @RequireTenant()
  @RequirePermissions(PermissionCode.NOTIFICATIONS_UPDATE)
  @ApiOperation({ summary: 'Marcar una notificación propia como leída' })
  markAsRead(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() actor: RequestUser) {
    return this.notificationsService.markAsRead(id, actor);
  }
}

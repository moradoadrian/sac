import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { PermissionCode } from '@sac/shared-types';
import {
  CurrentUser,
  RequirePermissions,
  RequireTenant,
} from '../common/decorators/auth.decorators';
import { RequestUser } from '../common/interfaces/request-user.interface';
import { AccessControlService } from './access-control.service';
import { AccessInfrastructureService } from './access-infrastructure.service';
import {
  QueryAccessEventsDto,
  QueryAccessPointsDto,
  QueryAdminAccessEventsDto,
  QueryInsideVisitorsDto,
  QueryResidentAccessHistoryDto,
  RegisterExitDto,
  RegisterManualEntryDto,
  RegisterQrEntryDto,
} from './dto/access-control.dto';
import {
  CreateAccessPointDto,
  ToggleAccessPointStatusDto,
  UpdateAccessPointDto,
} from './dto/access-infrastructure.dto';

@ApiTags('Access Control')
@ApiCookieAuth('sac_access_token')
@Controller('access-control')
export class AccessControlController {
  constructor(
    private readonly accessControlService: AccessControlService,
    private readonly infrastructureService: AccessInfrastructureService,
  ) {}

  @Get('access-points')
  @RequireTenant()
  @RequirePermissions(PermissionCode.ACCESS_EVENTS_READ)
  @ApiOperation({ summary: 'Consultar puntos de acceso configurados en el residencial activo' })
  listAccessPoints(@Query() query: QueryAccessPointsDto, @CurrentUser() actor: RequestUser) {
    return this.infrastructureService.listAccessPoints(query, actor);
  }

  @Post('access-points')
  @RequireTenant()
  @RequirePermissions(PermissionCode.ACCESS_POINTS_CREATE)
  @ApiOperation({ summary: 'Crear un nuevo punto de acceso físico en el residencial activo' })
  createAccessPoint(@Body() dto: CreateAccessPointDto, @CurrentUser() actor: RequestUser) {
    return this.infrastructureService.createAccessPoint(dto, actor);
  }

  @Post('access-points/init-default')
  @RequireTenant()
  @RequirePermissions(PermissionCode.ACCESS_EVENTS_READ_ALL)
  @ApiOperation({
    summary:
      'Inicializar el punto de acceso principal (MAIN_GATE) de forma idempotente si el residencial no tiene ninguno configurado',
  })
  initializeDefaultAccessPoint(@CurrentUser() actor: RequestUser) {
    return this.accessControlService.initializeDefaultAccessPoint(actor);
  }

  @Get('access-points/:id')
  @RequireTenant()
  @RequirePermissions(PermissionCode.ACCESS_POINTS_READ)
  @ApiOperation({ summary: 'Consultar detalle de un punto de acceso y sus dispositivos asociados' })
  findOneAccessPoint(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.infrastructureService.findOneAccessPoint(id, actor);
  }

  @Get('access-points/:id/devices')
  @RequireTenant()
  @RequirePermissions(PermissionCode.ACCESS_DEVICES_READ)
  @ApiOperation({ summary: 'Consultar dispositivos asociados a un punto de acceso' })
  listDevicesByAccessPoint(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.infrastructureService.listDevicesByAccessPoint(id, actor);
  }

  @Patch('access-points/:id')
  @RequireTenant()
  @RequirePermissions(PermissionCode.ACCESS_POINTS_UPDATE)
  @ApiOperation({ summary: 'Editar nombre, código, descripción, tipo y configuración de un punto de acceso' })
  updateAccessPoint(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateAccessPointDto,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.infrastructureService.updateAccessPoint(id, dto, actor);
  }

  @Patch('access-points/:id/status')
  @RequireTenant()
  @RequirePermissions(PermissionCode.ACCESS_POINTS_MANAGE)
  @ApiOperation({ summary: 'Activar o desactivar un punto de acceso' })
  toggleAccessPointStatus(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ToggleAccessPointStatusDto,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.infrastructureService.toggleAccessPointStatus(id, dto, actor);
  }

  @Delete('access-points/:id')
  @RequireTenant()
  @RequirePermissions(PermissionCode.ACCESS_POINTS_MANAGE)
  @ApiOperation({
    summary: 'Baja lógica de punto de acceso (rechaza eliminación física si posee eventos históricos o dispositivos)',
  })
  removeAccessPoint(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.infrastructureService.removeAccessPoint(id, actor);
  }

  @Get('summary')
  @RequireTenant()
  @RequirePermissions(PermissionCode.ACCESS_EVENTS_READ)
  @ApiOperation({
    summary: 'Resumen del turno de vigilancia (entradas/salidas hoy, visitantes dentro, rechazados)',
  })
  getGuardSummary(@CurrentUser() actor: RequestUser) {
    return this.accessControlService.getGuardSummary(actor);
  }

  @Get('inside')
  @RequireTenant()
  @RequirePermissions(PermissionCode.ACCESS_EVENTS_READ)
  @ApiOperation({
    summary: 'Listar entradas autorizadas pendientes de salida (visitantes actualmente dentro)',
  })
  listInside(@Query() query: QueryInsideVisitorsDto, @CurrentUser() actor: RequestUser) {
    return this.accessControlService.listVisitorsInside(query, actor);
  }

  @Post('entries/qr')
  @HttpCode(HttpStatus.OK)
  @RequireTenant()
  @RequirePermissions(PermissionCode.ACCESS_EVENTS_CREATE)
  @Throttle({ default: { limit: 40, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Validar código QR y registrar evento de entrada de forma atómica en una sola transacción PostgreSQL',
  })
  registerQrEntry(@Body() dto: RegisterQrEntryDto, @CurrentUser() actor: RequestUser) {
    return this.accessControlService.registerQrEntry(dto, actor);
  }

  @Post('entries/manual')
  @RequireTenant()
  @RequirePermissions(PermissionCode.ACCESS_EVENTS_MANUAL)
  @ApiOperation({
    summary: 'Registrar acceso manual justificado por el guardia (sin crear invitaciones QR ficticias)',
  })
  registerManualEntry(@Body() dto: RegisterManualEntryDto, @CurrentUser() actor: RequestUser) {
    return this.accessControlService.registerManualEntry(dto, actor);
  }

  @Post('exits')
  @RequireTenant()
  @RequirePermissions(PermissionCode.ACCESS_EVENTS_EXIT)
  @ApiOperation({
    summary: 'Registrar salida de un visitante vinculada a una entrada autorizada abierta',
  })
  registerExit(@Body() dto: RegisterExitDto, @CurrentUser() actor: RequestUser) {
    return this.accessControlService.registerExit(dto, actor);
  }

  @Get('events')
  @RequireTenant()
  @RequirePermissions(PermissionCode.ACCESS_EVENTS_READ)
  @ApiOperation({ summary: 'Consultar historial paginado de eventos de acceso del residencial activo' })
  listEvents(@Query() query: QueryAccessEventsDto, @CurrentUser() actor: RequestUser) {
    return this.accessControlService.listEvents(query, actor);
  }

  @Get('admin/summary')
  @RequirePermissions(PermissionCode.ACCESS_EVENTS_READ_ALL)
  @ApiQuery({ name: 'residentialId', required: false })
  @ApiOperation({
    summary:
      'Resumen administrativo de control de acceso (ADMIN: su residencial activo; SUPERADMIN: global o filtrado)',
  })
  getAdminSummary(
    @Query('residentialId') residentialId: string | undefined,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.accessControlService.getAdminSummary(actor, residentialId);
  }

  @Get('admin/events')
  @RequirePermissions(PermissionCode.ACCESS_EVENTS_READ_ALL)
  @ApiOperation({
    summary:
      'Supervisión administrativa paginada de eventos de acceso (ADMIN: residencial activo; SUPERADMIN: alcance global)',
  })
  listAdminEvents(@Query() query: QueryAdminAccessEventsDto, @CurrentUser() actor: RequestUser) {
    return this.accessControlService.listAdminEvents(query, actor);
  }

  @Get('my-history')
  @RequireTenant()
  @RequirePermissions(PermissionCode.RESIDENT_ACCESS_HISTORY_READ)
  @ApiOperation({
    summary:
      'Consultar historial paginado de accesos autorizados limitado exclusivamente a las viviendas del residente',
  })
  listMyHistory(@Query() query: QueryResidentAccessHistoryDto, @CurrentUser() actor: RequestUser) {
    return this.accessControlService.listResidentAccessHistory(query, actor);
  }

  @Get('events/:id')
  @RequirePermissions(PermissionCode.ACCESS_EVENTS_READ)
  @ApiOperation({ summary: 'Consultar detalle individual de un evento de acceso' })
  findOneEvent(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() actor: RequestUser) {
    return this.accessControlService.findOneEvent(id, actor);
  }
}

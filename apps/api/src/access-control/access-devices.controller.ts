import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PermissionCode } from '@sac/shared-types';
import {
  CurrentUser,
  RequirePermissions,
  RequireTenant,
} from '../common/decorators/auth.decorators';
import { RequestUser } from '../common/interfaces/request-user.interface';
import { AccessInfrastructureService } from './access-infrastructure.service';
import {
  CreateAccessDeviceDto,
  QueryAccessDevicesDto,
  ReassignAccessDeviceDto,
  ToggleAccessDeviceStatusDto,
  UpdateAccessDeviceDto,
} from './dto/access-infrastructure.dto';

@ApiTags('Access Devices')
@ApiCookieAuth('sac_access_token')
@Controller('access-control/access-devices')
export class AccessDevicesController {
  constructor(private readonly infrastructureService: AccessInfrastructureService) {}

  @Get()
  @RequireTenant()
  @RequirePermissions(PermissionCode.ACCESS_DEVICES_READ)
  @ApiOperation({ summary: 'Listar dispositivos de acceso del residencial activo (paginado y filtrable)' })
  list(@Query() query: QueryAccessDevicesDto, @CurrentUser() actor: RequestUser) {
    return this.infrastructureService.listAccessDevices(query, actor);
  }

  @Get(':id')
  @RequireTenant()
  @RequirePermissions(PermissionCode.ACCESS_DEVICES_READ)
  @ApiOperation({ summary: 'Consultar detalle administrativo y estado operativo de un dispositivo' })
  findOne(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() actor: RequestUser) {
    return this.infrastructureService.findOneAccessDevice(id, actor);
  }

  @Post()
  @RequireTenant()
  @RequirePermissions(PermissionCode.ACCESS_DEVICES_CREATE)
  @ApiOperation({ summary: 'Registrar un nuevo dispositivo asociado a un punto de acceso activo' })
  create(@Body() dto: CreateAccessDeviceDto, @CurrentUser() actor: RequestUser) {
    return this.infrastructureService.createAccessDevice(dto, actor);
  }

  @Patch(':id')
  @RequireTenant()
  @RequirePermissions(PermissionCode.ACCESS_DEVICES_UPDATE)
  @ApiOperation({ summary: 'Editar nombre, tipo, identificador, estado operativo o configuración de un dispositivo' })
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateAccessDeviceDto,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.infrastructureService.updateAccessDevice(id, dto, actor);
  }

  @Patch(':id/reassign')
  @RequireTenant()
  @RequirePermissions(PermissionCode.ACCESS_DEVICES_MANAGE)
  @ApiOperation({ summary: 'Reasignar de forma controlada un dispositivo a otro punto de acceso del mismo residencial' })
  reassign(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ReassignAccessDeviceDto,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.infrastructureService.reassignAccessDevice(id, dto, actor);
  }

  @Patch(':id/status')
  @RequireTenant()
  @RequirePermissions(PermissionCode.ACCESS_DEVICES_MANAGE)
  @ApiOperation({ summary: 'Activar o desactivar un dispositivo de acceso' })
  toggleStatus(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ToggleAccessDeviceStatusDto,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.infrastructureService.toggleAccessDeviceStatus(id, dto, actor);
  }

  @Delete(':id')
  @RequireTenant()
  @RequirePermissions(PermissionCode.ACCESS_DEVICES_MANAGE)
  @ApiOperation({
    summary: 'Baja lógica de dispositivo (impide eliminación física si tiene eventos históricos)',
  })
  remove(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() actor: RequestUser) {
    return this.infrastructureService.removeAccessDevice(id, actor);
  }
}

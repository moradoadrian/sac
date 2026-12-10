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
import {
  CreateVehicleDto,
  QueryVehiclesDto,
  ToggleVehicleStatusDto,
  UpdateVehicleDto,
} from './dto/vehicles.dto';
import { VehiclesService } from './vehicles.service';

@ApiTags('Vehicles')
@ApiCookieAuth('sac_access_token')
@RequireTenant()
@Controller('vehicles')
export class VehiclesController {
  constructor(private readonly vehiclesService: VehiclesService) {}

  @Post()
  @RequirePermissions(PermissionCode.VEHICLES_CREATE)
  @ApiOperation({
    summary: 'Registra un vehículo asociado a una vivienda y residente del residencial activo',
  })
  create(@Body() dto: CreateVehicleDto, @CurrentUser() actor: RequestUser) {
    return this.vehiclesService.create(dto, actor);
  }

  @Get()
  @RequirePermissions(PermissionCode.VEHICLES_READ)
  @ApiOperation({
    summary: 'Consulta vehículos con búsqueda por placa/residente/vivienda, filtros y paginación',
  })
  findAll(@Query() query: QueryVehiclesDto, @CurrentUser() actor: RequestUser) {
    return this.vehiclesService.findAll(query, actor);
  }

  @Get('property/:propertyId')
  @RequirePermissions(PermissionCode.VEHICLES_READ)
  @ApiOperation({ summary: 'Consulta todos los vehículos asociados a una vivienda específica' })
  findByProperty(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.vehiclesService.findByProperty(propertyId, actor);
  }

  @Get(':id')
  @RequirePermissions(PermissionCode.VEHICLES_READ)
  @ApiOperation({ summary: 'Obtiene el detalle de un vehículo del residencial activo' })
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: RequestUser) {
    return this.vehiclesService.findOne(id, actor);
  }

  @Patch(':id')
  @RequirePermissions(PermissionCode.VEHICLES_UPDATE)
  @ApiOperation({ summary: 'Edita la información de un vehículo registrado' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVehicleDto,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.vehiclesService.update(id, dto, actor);
  }

  @Patch(':id/status')
  @RequirePermissions(PermissionCode.VEHICLES_UPDATE)
  @ApiOperation({ summary: 'Activa o desactiva un vehículo (baja lógica)' })
  toggleStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ToggleVehicleStatusDto,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.vehiclesService.toggleStatus(id, dto.isActive, actor);
  }

  @Delete(':id')
  @RequirePermissions(PermissionCode.VEHICLES_DELETE)
  @ApiOperation({ summary: 'Aplica baja lógica a un vehículo preservando el historial' })
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: RequestUser) {
    return this.vehiclesService.softDelete(id, actor);
  }
}

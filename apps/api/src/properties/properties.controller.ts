import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PermissionCode } from '@sac/shared-types';
import {
  CurrentUser,
  RequirePermissions,
  RequireTenant,
} from '../common/decorators/auth.decorators';
import { RequestUser } from '../common/interfaces/request-user.interface';
import {
  CreatePropertyDto,
  QueryPropertiesDto,
  TogglePropertyStatusDto,
  UpdatePropertyDto,
} from './dto/properties.dto';
import { PropertiesService } from './properties.service';

@ApiTags('Properties')
@ApiCookieAuth('sac_access_token')
@RequireTenant()
@Controller('properties')
export class PropertiesController {
  constructor(private readonly propertiesService: PropertiesService) {}

  @Post()
  @RequirePermissions(PermissionCode.PROPERTIES_CREATE)
  @ApiOperation({ summary: 'Registra una nueva vivienda en el residencial activo' })
  create(@Body() dto: CreatePropertyDto, @CurrentUser() actor: RequestUser) {
    return this.propertiesService.create(dto, actor);
  }

  @Get()
  @RequirePermissions(PermissionCode.PROPERTIES_READ)
  @ApiOperation({ summary: 'Consulta viviendas del residencial activo' })
  findAll(@Query() query: QueryPropertiesDto, @CurrentUser() actor: RequestUser) {
    return this.propertiesService.findAll(query, actor);
  }

  @Get(':id')
  @RequirePermissions(PermissionCode.PROPERTIES_READ)
  @ApiOperation({ summary: 'Obtiene una vivienda y sus residentes asociados' })
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: RequestUser) {
    return this.propertiesService.findOne(id, actor);
  }

  @Patch(':id')
  @RequirePermissions(PermissionCode.PROPERTIES_UPDATE)
  @ApiOperation({ summary: 'Edita una vivienda del residencial activo' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePropertyDto,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.propertiesService.update(id, dto, actor);
  }

  @Patch(':id/status')
  @RequirePermissions(PermissionCode.PROPERTIES_TOGGLE)
  @ApiOperation({ summary: 'Activa o desactiva una vivienda' })
  toggleStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TogglePropertyStatusDto,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.propertiesService.toggleStatus(id, dto.isActive, actor);
  }

  @Delete(':id')
  @RequirePermissions(PermissionCode.PROPERTIES_TOGGLE)
  @ApiOperation({
    summary: 'Aplica baja lógica a una vivienda preservando residentes, invitaciones y accesos históricos',
  })
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: RequestUser) {
    return this.propertiesService.softDelete(id, actor);
  }
}

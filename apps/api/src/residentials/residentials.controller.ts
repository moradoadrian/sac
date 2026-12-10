import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PermissionCode } from '@sac/shared-types';
import {
  CurrentUser,
  PlatformAdminOnly,
  RequirePermissions,
} from '../common/decorators/auth.decorators';
import { RequestUser } from '../common/interfaces/request-user.interface';
import {
  CreateResidentialDto,
  QueryResidentialsDto,
  ToggleResidentialStatusDto,
  UpdateResidentialDto,
} from './dto/residentials.dto';
import { ResidentialsService } from './residentials.service';

@ApiTags('Residentials')
@ApiCookieAuth('sac_access_token')
@Controller('residentials')
export class ResidentialsController {
  constructor(private readonly residentialsService: ResidentialsService) {}

  @Post()
  @PlatformAdminOnly()
  @RequirePermissions(PermissionCode.RESIDENTIALS_CREATE)
  @ApiOperation({ summary: 'Crea un nuevo residencial y opcionalmente asocia su administrador inicial' })
  create(@Body() dto: CreateResidentialDto, @CurrentUser() actor: RequestUser) {
    return this.residentialsService.create(dto, actor);
  }

  @Get()
  @RequirePermissions(PermissionCode.RESIDENTIALS_READ)
  @ApiOperation({ summary: 'Consulta residenciales (todos para SUPERADMIN; solo propios para ADMIN)' })
  findAll(@Query() query: QueryResidentialsDto, @CurrentUser() actor: RequestUser) {
    return this.residentialsService.findAll(query, actor);
  }

  @Get(':id')
  @RequirePermissions(PermissionCode.RESIDENTIALS_READ)
  @ApiOperation({ summary: 'Obtiene el detalle de un residencial' })
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: RequestUser) {
    return this.residentialsService.findOne(id, actor);
  }

  @Patch(':id')
  @RequirePermissions(PermissionCode.RESIDENTIALS_UPDATE)
  @ApiOperation({ summary: 'Actualiza información de un residencial' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateResidentialDto,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.residentialsService.update(id, dto, actor);
  }

  @Patch(':id/status')
  @PlatformAdminOnly()
  @RequirePermissions(PermissionCode.RESIDENTIALS_TOGGLE)
  @ApiOperation({ summary: 'Activa o desactiva un residencial' })
  toggleStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ToggleResidentialStatusDto,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.residentialsService.toggleStatus(id, dto.isActive, actor);
  }

  @Delete(':id')
  @PlatformAdminOnly()
  @RequirePermissions(PermissionCode.RESIDENTIALS_TOGGLE)
  @ApiOperation({
    summary: 'Aplica baja lógica a un residencial preservando registros históricos relacionados',
  })
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: RequestUser) {
    return this.residentialsService.softDelete(id, actor);
  }
}

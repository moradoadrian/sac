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
  CreatePropertyResidentDto,
  QueryResidentsDto,
  ToggleResidentStatusDto,
  UpdatePropertyResidentDto,
} from './dto/residents.dto';
import { ResidentsService } from './residents.service';

@ApiTags('Residents')
@ApiCookieAuth('sac_access_token')
@RequireTenant()
@Controller('residents')
export class ResidentsController {
  constructor(private readonly residentsService: ResidentsService) {}

  @Post()
  @RequirePermissions(PermissionCode.RESIDENTS_CREATE)
  @ApiOperation({ summary: 'Asocia un residente a una vivienda del residencial activo con vigencia opcional' })
  create(@Body() dto: CreatePropertyResidentDto, @CurrentUser() actor: RequestUser) {
    return this.residentsService.create(dto, actor);
  }

  @Get()
  @RequirePermissions(PermissionCode.RESIDENTS_READ)
  @ApiOperation({ summary: 'Consulta residentes del residencial activo con filtros y paginación' })
  findAll(@Query() query: QueryResidentsDto, @CurrentUser() actor: RequestUser) {
    return this.residentsService.findAll(query, actor);
  }

  @Get('property/:propertyId')
  @RequirePermissions(PermissionCode.RESIDENTS_READ)
  @ApiOperation({ summary: 'Consulta todos los integrantes de una vivienda' })
  findByProperty(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.residentsService.findByProperty(propertyId, actor);
  }

  @Patch(':id')
  @RequirePermissions(PermissionCode.RESIDENTS_UPDATE)
  @ApiOperation({ summary: 'Actualiza relación, estado principal, vigencia o permisos del residente' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePropertyResidentDto,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.residentsService.update(id, dto, actor);
  }

  @Patch(':id/status')
  @RequirePermissions(PermissionCode.RESIDENTS_UPDATE)
  @ApiOperation({ summary: 'Activa o desactiva un residente en su vivienda (baja lógica)' })
  toggleStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ToggleResidentStatusDto,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.residentsService.toggleStatus(id, dto.isActive, actor);
  }

  @Delete(':id')
  @RequirePermissions(PermissionCode.RESIDENTS_DELETE)
  @ApiOperation({ summary: 'Aplica baja lógica al residente en su vivienda preservando el historial' })
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: RequestUser) {
    return this.residentsService.remove(id, actor);
  }
}

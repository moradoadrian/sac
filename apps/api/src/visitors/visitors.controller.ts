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
  CreateVisitorDto,
  QueryVisitorsDto,
  ToggleVisitorStatusDto,
  UpdateVisitorDto,
} from './dto/visitors.dto';
import { VisitorsService } from './visitors.service';

@ApiTags('Visitors')
@ApiCookieAuth('sac_access_token')
@RequireTenant()
@Controller('visitors')
export class VisitorsController {
  constructor(private readonly visitorsService: VisitorsService) {}

  @Post()
  @RequirePermissions(PermissionCode.VISITORS_CREATE)
  @ApiOperation({ summary: 'Registra un visitante dentro del residencial activo' })
  create(@Body() dto: CreateVisitorDto, @CurrentUser() actor: RequestUser) {
    return this.visitorsService.create(dto, actor);
  }

  @Get()
  @RequirePermissions(PermissionCode.VISITORS_READ)
  @ApiOperation({ summary: 'Lista visitantes del residencial activo con búsqueda y paginación' })
  findAll(@Query() query: QueryVisitorsDto, @CurrentUser() actor: RequestUser) {
    return this.visitorsService.findAll(query, actor);
  }

  @Get(':id')
  @RequirePermissions(PermissionCode.VISITORS_READ)
  @ApiOperation({ summary: 'Obtiene el detalle del visitante y su historial de invitaciones' })
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: RequestUser) {
    return this.visitorsService.findOne(id, actor);
  }

  @Patch(':id')
  @RequirePermissions(PermissionCode.VISITORS_UPDATE)
  @ApiOperation({ summary: 'Actualiza los datos de un visitante del residencial activo' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVisitorDto,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.visitorsService.update(id, dto, actor);
  }

  @Patch(':id/status')
  @RequirePermissions(PermissionCode.VISITORS_DELETE)
  @ApiOperation({ summary: 'Activa o desactiva un visitante (baja lógica)' })
  toggleStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ToggleVisitorStatusDto,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.visitorsService.toggleStatus(id, dto.isActive, actor);
  }

  @Delete(':id')
  @RequirePermissions(PermissionCode.VISITORS_DELETE)
  @ApiOperation({ summary: 'Aplica baja lógica a un visitante preservando historial de invitaciones' })
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: RequestUser) {
    return this.visitorsService.softDelete(id, actor);
  }
}

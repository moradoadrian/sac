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
  CreateAuthorizedContactDto,
  QueryAuthorizedContactsDto,
  ToggleAuthorizedContactStatusDto,
  UpdateAuthorizedContactDto,
} from './dto/authorized-contacts.dto';
import { AuthorizedContactsService } from './authorized-contacts.service';

@ApiTags('Authorized Contacts')
@ApiCookieAuth('sac_access_token')
@RequireTenant()
@Controller('authorized-contacts')
export class AuthorizedContactsController {
  constructor(private readonly service: AuthorizedContactsService) {}

  @Post()
  @RequirePermissions(PermissionCode.AUTHORIZED_CONTACTS_CREATE)
  @ApiOperation({ summary: 'Registra un contacto autorizado para una vivienda del residencial activo' })
  create(@Body() dto: CreateAuthorizedContactDto, @CurrentUser() actor: RequestUser) {
    return this.service.create(dto, actor);
  }

  @Get()
  @RequirePermissions(PermissionCode.AUTHORIZED_CONTACTS_READ)
  @ApiOperation({ summary: 'Lista contactos autorizados con filtros, vigencia y paginación' })
  findAll(@Query() query: QueryAuthorizedContactsDto, @CurrentUser() actor: RequestUser) {
    return this.service.findAll(query, actor);
  }

  @Get(':id')
  @RequirePermissions(PermissionCode.AUTHORIZED_CONTACTS_READ)
  @ApiOperation({ summary: 'Obtiene el detalle de un contacto autorizado' })
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: RequestUser) {
    return this.service.findOne(id, actor);
  }

  @Patch(':id')
  @RequirePermissions(PermissionCode.AUTHORIZED_CONTACTS_UPDATE)
  @ApiOperation({ summary: 'Edita datos o vigencia de un contacto autorizado' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAuthorizedContactDto,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.service.update(id, dto, actor);
  }

  @Patch(':id/status')
  @RequirePermissions(PermissionCode.AUTHORIZED_CONTACTS_UPDATE)
  @ApiOperation({ summary: 'Activa o desactiva un contacto autorizado' })
  toggleStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ToggleAuthorizedContactStatusDto,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.service.toggleStatus(id, dto.isActive, actor);
  }

  @Delete(':id')
  @RequirePermissions(PermissionCode.AUTHORIZED_CONTACTS_DELETE)
  @ApiOperation({ summary: 'Aplica baja lógica a un contacto autorizado preservando el historial' })
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: RequestUser) {
    return this.service.softDelete(id, actor);
  }
}

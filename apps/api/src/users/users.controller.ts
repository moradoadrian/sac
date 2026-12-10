import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PermissionCode } from '@sac/shared-types';
import { CurrentUser, RequirePermissions } from '../common/decorators/auth.decorators';
import { RequestUser } from '../common/interfaces/request-user.interface';
import {
  AssignUserMembershipDto,
  CreateUserDto,
  QueryUsersDto,
  ToggleUserStatusDto,
  UpdateUserDto,
} from './dto/users.dto';
import { UsersService } from './users.service';

@ApiTags('Users')
@ApiCookieAuth('sac_access_token')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Post()
  @RequirePermissions(PermissionCode.USERS_CREATE)
  @ApiOperation({ summary: 'Crea un usuario y lo asocia al residencial correspondiente con sus roles' })
  create(@Body() dto: CreateUserDto, @CurrentUser() actor: RequestUser) {
    return this.usersService.create(dto, actor);
  }

  @Get()
  @RequirePermissions(PermissionCode.USERS_READ)
  @ApiOperation({ summary: 'Consulta usuarios dentro del contexto autorizado' })
  findAll(@Query() query: QueryUsersDto, @CurrentUser() actor: RequestUser) {
    return this.usersService.findAll(query, actor);
  }

  @Get(':id')
  @RequirePermissions(PermissionCode.USERS_READ)
  @ApiOperation({ summary: 'Obtiene el detalle de un usuario' })
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: RequestUser) {
    return this.usersService.findOne(id, actor);
  }

  @Patch(':id')
  @RequirePermissions(PermissionCode.USERS_UPDATE)
  @ApiOperation({ summary: 'Edita los datos de perfil de un usuario' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.usersService.update(id, dto, actor);
  }

  @Patch(':id/status')
  @RequirePermissions(PermissionCode.USERS_TOGGLE)
  @ApiOperation({ summary: 'Activa o desactiva un usuario y revoca sesiones si se desactiva' })
  toggleStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ToggleUserStatusDto,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.usersService.toggleStatus(id, dto.isActive, actor);
  }

  @Put(':id/memberships')
  @RequirePermissions(PermissionCode.MEMBERSHIPS_MANAGE)
  @ApiOperation({ summary: 'Asocia o actualiza la membresía y roles del usuario en un residencial' })
  assignMembership(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignUserMembershipDto,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.usersService.assignMembership(id, dto, actor);
  }
}

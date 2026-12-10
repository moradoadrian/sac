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
  CreateMembershipDto,
  QueryMembershipsDto,
  UpdateMembershipDto,
} from './dto/memberships.dto';
import { MembershipsService } from './memberships.service';

@ApiTags('Memberships')
@ApiCookieAuth('sac_access_token')
@RequireTenant()
@Controller('memberships')
export class MembershipsController {
  constructor(private readonly membershipsService: MembershipsService) {}

  @Get()
  @RequirePermissions(PermissionCode.MEMBERSHIPS_MANAGE)
  @ApiOperation({ summary: 'Lista las membresías y roles del residencial activo' })
  findAll(@Query() query: QueryMembershipsDto, @CurrentUser() actor: RequestUser) {
    return this.membershipsService.findAll(query, actor);
  }

  @Post()
  @RequirePermissions(PermissionCode.MEMBERSHIPS_MANAGE)
  @ApiOperation({
    summary:
      'Asocia un usuario existente (por userId o email) al residencial activo con uno o más roles',
  })
  create(@Body() dto: CreateMembershipDto, @CurrentUser() actor: RequestUser) {
    return this.membershipsService.createByDto(dto, actor);
  }

  @Patch(':id')
  @RequirePermissions(PermissionCode.MEMBERSHIPS_MANAGE)
  @ApiOperation({ summary: 'Actualiza roles o estado de una membresía del residencial activo' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMembershipDto,
    @CurrentUser() actor: RequestUser,
  ) {
    return this.membershipsService.update(id, dto, actor);
  }

  @Delete(':id')
  @RequirePermissions(PermissionCode.MEMBERSHIPS_MANAGE)
  @ApiOperation({ summary: 'Desactiva una membresía dentro del residencial activo' })
  deactivate(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() actor: RequestUser) {
    return this.membershipsService.deactivate(id, actor);
  }
}

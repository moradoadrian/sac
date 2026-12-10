import { Controller, Get } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PermissionCode, RoleCode } from '@sac/shared-types';
import { CurrentUser, RequirePermissions } from '../common/decorators/auth.decorators';
import { RequestUser } from '../common/interfaces/request-user.interface';
import { PrismaService } from '../common/prisma/prisma.service';

@ApiTags('Roles')
@ApiCookieAuth('sac_access_token')
@Controller('roles')
export class RolesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @RequirePermissions(PermissionCode.ROLES_READ)
  @ApiOperation({ summary: 'Lista los roles disponibles y sus permisos asociados' })
  async findAll(@CurrentUser() actor: RequestUser) {
    const roles = await this.prisma.role.findMany({
      where: {
        isSystem: true,
        ...(actor.isPlatformAdmin ? {} : { code: { not: RoleCode.SUPERADMIN } }),
      },
      include: {
        rolePermissions: {
          include: { permission: true },
        },
      },
      orderBy: { code: 'asc' },
    });

    return roles.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      isSystem: r.isSystem,
      permissions: r.rolePermissions.map((rp) => rp.permission.code),
    }));
  }
}

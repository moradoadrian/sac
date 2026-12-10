import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionCode, RoleCode } from '@sac/shared-types';
import {
  IS_PUBLIC_KEY,
  PLATFORM_ADMIN_ONLY_KEY,
  REQUIRE_PERMISSIONS_KEY,
  REQUIRE_ROLES_KEY,
} from '../decorators/auth.decorators';
import { RequestUser } from '../interfaces/request-user.interface';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') {
      return true;
    }

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const req = context.switchToHttp().getRequest<{ user?: RequestUser }>();
    const user = req.user;
    if (!user) {
      throw new ForbiddenException('Usuario no autenticado');
    }

    const platformAdminOnly = this.reflector.getAllAndOverride<boolean>(PLATFORM_ADMIN_ONLY_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (platformAdminOnly && !user.isPlatformAdmin) {
      throw new ForbiddenException('Esta operación requiere privilegios de SUPERADMIN');
    }

    const requiredRoles = this.reflector.getAllAndOverride<RoleCode[]>(REQUIRE_ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (requiredRoles && requiredRoles.length > 0 && !user.isPlatformAdmin) {
      const userRoles = new Set(user.activeRoles);
      const hasAnyAllowedRole = requiredRoles.some((role) => userRoles.has(role));
      if (!hasAnyAllowedRole) {
        throw new ForbiddenException(
          `Rol insuficiente para esta operación (requiere: ${requiredRoles.join(', ')})`,
        );
      }
    }

    const requiredPermissions = this.reflector.getAllAndOverride<PermissionCode[]>(
      REQUIRE_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredPermissions || requiredPermissions.length === 0) {
      return true;
    }

    if (user.isPlatformAdmin) {
      return true;
    }

    const userPerms = new Set(user.activePermissions);
    const missing = requiredPermissions.filter((perm) => !userPerms.has(perm));
    if (missing.length > 0) {
      throw new ForbiddenException(
        `Permisos insuficientes para esta operación (${missing.join(', ')})`,
      );
    }

    return true;
  }
}

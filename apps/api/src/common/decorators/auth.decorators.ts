import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { PermissionCode, RoleCode } from '@sac/shared-types';
import { RequestUser } from '../interfaces/request-user.interface';

export const IS_PUBLIC_KEY = 'isPublic';
export const REQUIRE_PERMISSIONS_KEY = 'requirePermissions';
export const REQUIRE_ROLES_KEY = 'requireRoles';
export const REQUIRE_TENANT_KEY = 'requireTenant';
export const PLATFORM_ADMIN_ONLY_KEY = 'platformAdminOnly';
export const SKIP_CSRF_KEY = 'skipCsrf';
export const ALLOW_TENANT_SWITCH_BODY_KEY = 'allowTenantSwitchBody';

export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
export const SkipCsrf = () => SetMetadata(SKIP_CSRF_KEY, true);
export const AllowTenantSwitchBody = () => SetMetadata(ALLOW_TENANT_SWITCH_BODY_KEY, true);
export const RequirePermissions = (...permissions: PermissionCode[]) =>
  SetMetadata(REQUIRE_PERMISSIONS_KEY, permissions);
export const RequireRoles = (...roles: RoleCode[]) => SetMetadata(REQUIRE_ROLES_KEY, roles);
export const RequireTenant = () => SetMetadata(REQUIRE_TENANT_KEY, true);
export const PlatformAdminOnly = () => SetMetadata(PLATFORM_ADMIN_ONLY_KEY, true);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): RequestUser => {
    const request = ctx.switchToHttp().getRequest<{ user: RequestUser }>();
    return request.user;
  },
);

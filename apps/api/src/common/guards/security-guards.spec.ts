import { BadRequestException, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionCode, RoleCode } from '@sac/shared-types';
import { CsrfGuard } from './csrf.guard';
import { PermissionsGuard } from './permissions.guard';
import { TenantContextGuard } from './tenant-context.guard';
import { RequestUser } from '../interfaces/request-user.interface';

function createHttpContext(req: Record<string, unknown>): ExecutionContext {
  return {
    getType: () => 'http',
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as unknown as ExecutionContext;
}

describe('Security Guards (CSRF, TenantContext, Permissions)', () => {
  const baseUser: RequestUser = {
    userId: 'user-1',
    email: 'admin@res-a.com',
    firstName: 'Ana',
    lastName: 'Admin',
    sessionId: 'session-1',
    isPlatformAdmin: false,
    activeResidentialId: 'res-a',
    activeRoles: [RoleCode.ADMIN],
    activePermissions: [PermissionCode.PROPERTIES_READ, PermissionCode.PROPERTIES_CREATE],
    allowedResidentialIds: ['res-a'],
  };

  describe('TenantContextGuard', () => {
    it('blocks forged X-Residential-Id header mismatching active session tenant', () => {
      const reflector = {
        getAllAndOverride: jest.fn((key: string) => key === 'requireTenant'),
      } as unknown as Reflector;
      const guard = new TenantContextGuard(reflector);

      const ctx = createHttpContext({
        user: baseUser,
        headers: { 'x-residential-id': 'res-b' },
      });

      expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
    });

    it('rejects requests requiring tenant when no activeResidentialId is set', () => {
      const reflector = {
        getAllAndOverride: jest.fn((key: string) => key === 'requireTenant'),
      } as unknown as Reflector;
      const guard = new TenantContextGuard(reflector);

      const ctx = createHttpContext({
        user: { ...baseUser, activeResidentialId: null },
        headers: {},
      });

      expect(() => guard.canActivate(ctx)).toThrow(BadRequestException);
    });

    it('blocks forged body.residentialId or query.residentialId for non-platform-admins', () => {
      const reflector = {
        getAllAndOverride: jest.fn(() => false),
      } as unknown as Reflector;
      const guard = new TenantContextGuard(reflector);

      expect(() =>
        guard.canActivate(
          createHttpContext({
            user: baseUser,
            headers: {},
            query: { residentialId: 'res-b' },
            body: {},
          }),
        ),
      ).toThrow(ForbiddenException);

      expect(() =>
        guard.canActivate(
          createHttpContext({
            user: baseUser,
            headers: {},
            query: {},
            body: { residentialId: 'res-b' },
          }),
        ),
      ).toThrow(ForbiddenException);
    });

    it('allows requests when user has active membership in activeResidentialId', () => {
      const reflector = {
        getAllAndOverride: jest.fn((key: string) => key === 'requireTenant'),
      } as unknown as Reflector;
      const guard = new TenantContextGuard(reflector);

      const ctx = createHttpContext({
        user: baseUser,
        headers: {},
      });

      expect(guard.canActivate(ctx)).toBe(true);
    });
  });

  describe('PermissionsGuard', () => {
    it('blocks non-platform-admin from PlatformAdminOnly endpoints', () => {
      const reflector = {
        getAllAndOverride: jest.fn((key: string) => key === 'platformAdminOnly'),
      } as unknown as Reflector;
      const guard = new PermissionsGuard(reflector);

      const ctx = createHttpContext({ user: baseUser });
      expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
    });

    it('blocks users missing required permissions', () => {
      const reflector = {
        getAllAndOverride: jest.fn((key: string) =>
          key === 'requirePermissions' ? [PermissionCode.RESIDENTIALS_CREATE] : false,
        ),
      } as unknown as Reflector;
      const guard = new PermissionsGuard(reflector);

      const ctx = createHttpContext({ user: baseUser });
      expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
    });

    it('enforces RequireRoles decorator when configured', () => {
      const reflector = {
        getAllAndOverride: jest.fn((key: string) =>
          key === 'requireRoles' ? [RoleCode.GUARD] : false,
        ),
      } as unknown as Reflector;
      const guard = new PermissionsGuard(reflector);

      expect(() => guard.canActivate(createHttpContext({ user: baseUser }))).toThrow(
        ForbiddenException,
      );
      expect(
        guard.canActivate(
          createHttpContext({ user: { ...baseUser, activeRoles: [RoleCode.GUARD] } }),
        ),
      ).toBe(true);
    });

    it('allows SUPERADMIN regardless of individual permission list', () => {
      const reflector = {
        getAllAndOverride: jest.fn((key: string) =>
          key === 'requirePermissions' ? [PermissionCode.PLATFORM_MANAGE] : key === 'platformAdminOnly',
        ),
      } as unknown as Reflector;
      const guard = new PermissionsGuard(reflector);

      const ctx = createHttpContext({
        user: { ...baseUser, isPlatformAdmin: true, activeRoles: [RoleCode.SUPERADMIN] },
      });
      expect(guard.canActivate(ctx)).toBe(true);
    });
  });

  describe('CsrfGuard', () => {
    const reflector = {
      getAllAndOverride: jest.fn(() => false),
    } as unknown as Reflector;
    const guard = new CsrfGuard(reflector);

    it('allows safe GET requests without CSRF header', () => {
      const ctx = createHttpContext({
        method: 'GET',
        cookies: { sac_access_token: 'jwt', sac_csrf_token: 'abc' },
        headers: {},
      });
      expect(guard.canActivate(ctx)).toBe(true);
    });

    it('rejects cookie-authenticated POST without matching X-CSRF-Token', () => {
      const ctx = createHttpContext({
        method: 'POST',
        cookies: { sac_access_token: 'jwt', sac_csrf_token: 'expected-token' },
        headers: { 'x-csrf-token': 'wrong-token' },
      });
      expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
    });

    it('allows cookie-authenticated POST with matching X-CSRF-Token', () => {
      const ctx = createHttpContext({
        method: 'POST',
        cookies: { sac_access_token: 'jwt', sac_csrf_token: 'valid-token' },
        headers: { 'x-csrf-token': 'valid-token' },
      });
      expect(guard.canActivate(ctx)).toBe(true);
    });
  });
});

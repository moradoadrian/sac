import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { RoleCode } from '@sac/shared-types';
import { TenantPolicyService } from './tenant-policy.service';
import { RequestUser } from '../interfaces/request-user.interface';

describe('TenantPolicyService', () => {
  const policy = new TenantPolicyService();

  const RES_A = '11111111-1111-4111-8111-111111111111';
  const RES_B = '22222222-2222-4222-8222-222222222222';

  const tenantAdmin: RequestUser = {
    userId: 'admin-a',
    email: 'admin@a.com',
    firstName: 'Ana',
    lastName: 'Admin',
    sessionId: 'sess-1',
    isPlatformAdmin: false,
    activeResidentialId: RES_A,
    activeRoles: [RoleCode.ADMIN],
    activePermissions: [],
    allowedResidentialIds: [RES_A],
  };

  const superAdmin: RequestUser = {
    ...tenantAdmin,
    userId: 'super-1',
    isPlatformAdmin: true,
    activeResidentialId: null,
    activeRoles: [RoleCode.SUPERADMIN],
    allowedResidentialIds: [],
  };

  it('resolves tenant strictly from activeResidentialId for non-platform admins and blocks cross-tenant requests', () => {
    expect(policy.resolveRequiredResidentialId(tenantAdmin)).toBe(RES_A);
    expect(policy.resolveRequiredResidentialId(tenantAdmin, RES_A)).toBe(RES_A);
    expect(() => policy.resolveRequiredResidentialId(tenantAdmin, RES_B)).toThrow(
      ForbiddenException,
    );
  });

  it('allows SUPERADMIN to target explicit residentialId or requires one if none active', () => {
    expect(policy.resolveRequiredResidentialId(superAdmin, RES_B)).toBe(RES_B);
    expect(() => policy.resolveRequiredResidentialId(superAdmin)).toThrow(BadRequestException);
  });

  it('blocks assigning SUPERADMIN role at residential level and rejects empty role list', () => {
    expect(() => policy.assertAssignableTenantRoles([])).toThrow(BadRequestException);
    expect(() => policy.assertAssignableTenantRoles([RoleCode.SUPERADMIN])).toThrow(
      ForbiddenException,
    );
    expect(() => policy.assertAssignableTenantRoles([RoleCode.ADMIN, RoleCode.GUARD])).not.toThrow();
  });

  it('prevents a tenant ADMIN from globally disabling a user who belongs to another residential or is SUPERADMIN', () => {
    expect(() =>
      policy.assertCanToggleGlobalUserStatus(tenantAdmin, tenantAdmin.userId, [RES_A], false),
    ).toThrow(BadRequestException);

    expect(() =>
      policy.assertCanToggleGlobalUserStatus(tenantAdmin, 'other-user', [RES_A, RES_B], false),
    ).toThrow(ForbiddenException);

    expect(() =>
      policy.assertCanToggleGlobalUserStatus(tenantAdmin, 'super-1', [RES_A], true),
    ).toThrow(ForbiddenException);

    expect(() =>
      policy.assertCanToggleGlobalUserStatus(tenantAdmin, 'local-only-user', [RES_A], false),
    ).not.toThrow();

    expect(() =>
      policy.assertCanToggleGlobalUserStatus(superAdmin, 'other-user', [RES_A, RES_B], false),
    ).not.toThrow();
  });
});

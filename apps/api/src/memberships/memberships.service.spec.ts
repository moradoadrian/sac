import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { MembershipStatus, RoleCode } from '@sac/shared-types';
import { MembershipsService } from './memberships.service';
import { TenantPolicyService } from '../common/policies/tenant-policy.service';
import { RequestUser } from '../common/interfaces/request-user.interface';

describe('MembershipsService', () => {
  const RES_A = '11111111-1111-4111-8111-111111111111';
  const RES_B = '22222222-2222-4222-8222-222222222222';
  const tenantPolicy = new TenantPolicyService();

  const adminResA: RequestUser = {
    userId: 'admin-a',
    email: 'admin@res-a.com',
    firstName: 'Ana',
    lastName: 'Admin',
    sessionId: 'sess-a',
    isPlatformAdmin: false,
    activeResidentialId: RES_A,
    activeRoles: [RoleCode.ADMIN],
    activePermissions: [],
    allowedResidentialIds: [RES_A],
  };

  it('blocks tenant ADMIN from managing memberships in another residential', async () => {
    const service = new MembershipsService({} as never, { log: jest.fn() } as never, tenantPolicy);

    await expect(
      service.upsertMembership(
        { userId: 'u-1', residentialId: RES_B, roles: [RoleCode.GUARD] },
        adminResA,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('blocks assigning SUPERADMIN role via residential memberships', async () => {
    const service = new MembershipsService({} as never, { log: jest.fn() } as never, tenantPolicy);

    await expect(
      service.upsertMembership(
        { userId: 'u-1', residentialId: RES_A, roles: [RoleCode.SUPERADMIN] },
        adminResA,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('prevents deactivating a membership belonging to another residential or self-deactivation', async () => {
    const prismaMock: any = {
      residentialMember: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 'm-self', userId: adminResA.userId, residentialId: RES_A }),
      },
    };
    prismaMock.runWithTenantContext = jest.fn(async (_ctx: unknown, cb: (tx: unknown) => Promise<unknown>) =>
      cb(prismaMock),
    );
    const service = new MembershipsService(
      prismaMock as never,
      { log: jest.fn() } as never,
      tenantPolicy,
    );

    await expect(service.deactivate('m-from-res-b', adminResA)).rejects.toThrow(NotFoundException);
    await expect(service.deactivate('m-self', adminResA)).rejects.toThrow(BadRequestException);
  });

  it('clears activeResidentialId on active sessions when deactivating a membership', async () => {
    const refreshUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    const memberUpdate = jest.fn().mockResolvedValue({ id: 'm-1', status: MembershipStatus.INACTIVE });
    const prismaMock = {
      residentialMember: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'm-1',
          userId: 'guard-1',
          residentialId: RES_A,
        }),
        update: memberUpdate,
      },
      refreshSession: { updateMany: refreshUpdateMany },
      runWithTenantContext: jest.fn(async (_ctx: unknown, cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          residentialMember: {
            findFirst: jest.fn().mockResolvedValue({
              id: 'm-1',
              userId: 'guard-1',
              residentialId: RES_A,
            }),
            update: memberUpdate,
          },
          refreshSession: { updateMany: refreshUpdateMany },
        }),
      ),
    };
    const auditMock = { log: jest.fn() };
    const service = new MembershipsService(prismaMock as never, auditMock as never, tenantPolicy);

    await service.deactivate('m-1', adminResA);
    expect(memberUpdate).toHaveBeenCalledWith({
      where: { id_residentialId: { id: 'm-1', residentialId: RES_A } },
      data: { status: MembershipStatus.INACTIVE },
    });
    expect(refreshUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'guard-1', activeResidentialId: RES_A, revokedAt: null },
        data: { activeResidentialId: null },
      }),
    );
  });
});

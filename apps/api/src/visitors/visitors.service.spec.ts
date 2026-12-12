import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { RoleCode } from '@sac/shared-types';
import { VisitorsService } from './visitors.service';
import { TenantPolicyService } from '../common/policies/tenant-policy.service';
import { RequestUser } from '../common/interfaces/request-user.interface';

describe('VisitorsService', () => {
  const RES_A = '11111111-1111-4111-8111-111111111111';
  const tenantPolicy = new TenantPolicyService();

  const adminA: RequestUser = {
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

  it('requires documentType when documentLast4 is provided', async () => {
    const service = new VisitorsService({} as never, { log: jest.fn() } as never, tenantPolicy);
    await expect(
      service.create({ fullName: 'Pedro', documentLast4: '1234' }, adminA),
    ).rejects.toThrow(BadRequestException);
  });

  it('prevents duplicate visitor with same fullName and phone inside the same residential', async () => {
    const prismaMock: any = {
      visitor: {
        findFirst: jest.fn().mockResolvedValue({ id: 'v-existing' }),
      },
    };
    prismaMock.runWithTenantContext = jest.fn(async (_ctx: unknown, cb: (tx: unknown) => Promise<unknown>) =>
      cb(prismaMock),
    );
    const service = new VisitorsService(prismaMock as never, { log: jest.fn() } as never, tenantPolicy);
    await expect(
      service.create({ fullName: 'Pedro López', phone: '+524771112233' }, adminA),
    ).rejects.toThrow(ConflictException);
  });

  it('returns 404 for cross-tenant visitor lookup and softDelete preserves history', async () => {
    const update = jest.fn().mockResolvedValue({
      id: 'v-1',
      residentialId: RES_A,
      fullName: 'Pedro',
      phone: null,
      email: null,
      documentType: null,
      documentLast4: null,
      notes: null,
      isActive: false,
      createdAt: new Date(),
      updatedAt: new Date(),
      _count: { invitations: 2 },
    });
    const prismaMock: any = {
      visitor: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 'v-1', residentialId: RES_A, fullName: 'Pedro', phone: null }),
        update,
      },
    };
    prismaMock.runWithTenantContext = jest.fn(async (_ctx: unknown, cb: (tx: unknown) => Promise<unknown>) =>
      cb(prismaMock),
    );
    const auditMock = { log: jest.fn() };
    const service = new VisitorsService(prismaMock as never, auditMock as never, tenantPolicy);

    await expect(service.findOne('v-from-other-res', adminA)).rejects.toThrow(NotFoundException);

    const res = await service.softDelete('v-1', adminA);
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id_residentialId: { id: 'v-1', residentialId: RES_A } },
        data: expect.objectContaining({ isActive: false }),
      }),
    );
    expect(res.visitor.isActive).toBe(false);
  });
});

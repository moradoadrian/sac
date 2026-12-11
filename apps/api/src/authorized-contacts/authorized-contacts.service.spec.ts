import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { RoleCode } from '@sac/shared-types';
import { AuthorizedContactsService } from './authorized-contacts.service';
import { TenantPolicyService } from '../common/policies/tenant-policy.service';
import { RequestUser } from '../common/interfaces/request-user.interface';

describe('AuthorizedContactsService', () => {
  const RES_A = '11111111-1111-4111-8111-111111111111';
  const PROP_A = '22222222-2222-4222-8222-222222222222';
  const PROP_B = '33333333-3333-4333-8333-333333333333';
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

  const residentA: RequestUser = {
    ...adminA,
    userId: 'res-user-1',
    activeRoles: [RoleCode.RESIDENT],
  };

  const withRlsMock = <T extends Record<string, unknown>>(mock: T) => {
    (mock as Record<string, unknown>).runWithTenantContext = jest.fn(
      async (_ctx: unknown, cb: (tx: unknown) => Promise<unknown>) => cb(mock),
    );
    return mock;
  };

  it('rejects reversed validity dates before hitting DB', async () => {
    const service = new AuthorizedContactsService({} as never, { log: jest.fn() } as never, tenantPolicy);
    await expect(
      service.create(
        {
          propertyId: PROP_A,
          fullName: 'María',
          phone: '+524771112233',
          relationship: 'Familiar',
          validFrom: '2026-12-10T00:00:00.000Z',
          validUntil: '2026-12-01T00:00:00.000Z',
        },
        adminA,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('blocks cross-tenant property contact creation (404)', async () => {
    const prismaMock = withRlsMock({
      property: { findFirst: jest.fn().mockResolvedValue(null) },
    });
    const service = new AuthorizedContactsService(
      prismaMock as never,
      { log: jest.fn() } as never,
      tenantPolicy,
    );

    await expect(
      service.create(
        {
          propertyId: PROP_B,
          fullName: 'Intruso',
          phone: '+524771112233',
          relationship: 'Emergencia',
        },
        adminA,
      ),
    ).rejects.toThrow(NotFoundException);
  });

  it('blocks a RESIDENT from creating contacts on a property they do not belong to', async () => {
    const prismaMock = withRlsMock({
      property: { findFirst: jest.fn().mockResolvedValue({ id: PROP_A, residentialId: RES_A }) },
      propertyResident: { findFirst: jest.fn().mockResolvedValue(null) },
    });
    const service = new AuthorizedContactsService(
      prismaMock as never,
      { log: jest.fn() } as never,
      tenantPolicy,
    );

    await expect(
      service.create(
        {
          propertyId: PROP_A,
          fullName: 'Contacto Ajeno',
          phone: '+524771112233',
          relationship: 'Familiar',
        },
        residentA,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('prevents duplicate phone within the same property and residential', async () => {
    const prismaMock = withRlsMock({
      property: { findFirst: jest.fn().mockResolvedValue({ id: PROP_A, residentialId: RES_A }) },
      authorizedContact: {
        findUnique: jest.fn().mockResolvedValue({ id: 'existing-contact' }),
      },
    });
    const service = new AuthorizedContactsService(
      prismaMock as never,
      { log: jest.fn() } as never,
      tenantPolicy,
    );

    await expect(
      service.create(
        {
          propertyId: PROP_A,
          fullName: 'Duplicado',
          phone: '+524771112233',
          relationship: 'Familiar',
        },
        adminA,
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('softDelete performs logical deactivation instead of physical deletion', async () => {
    const update = jest.fn().mockResolvedValue({
      id: 'c-1',
      residentialId: RES_A,
      propertyId: PROP_A,
      fullName: 'María',
      phone: '+524771112233',
      email: null,
      relationship: 'Emergencia',
      notes: null,
      isActive: false,
      validFrom: null,
      validUntil: null,
      createdByUserId: adminA.userId,
      property: { id: PROP_A, identifier: 'Casa 1', type: 'HOUSE' },
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const prismaMock = withRlsMock({
      authorizedContact: {
        findFirst: jest.fn().mockResolvedValue({ id: 'c-1', residentialId: RES_A, propertyId: PROP_A }),
        update,
      },
    });
    const auditMock = { log: jest.fn() };
    const service = new AuthorizedContactsService(prismaMock as never, auditMock as never, tenantPolicy);

    const res = await service.softDelete('c-1', adminA);
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id_residentialId: { id: 'c-1', residentialId: RES_A } },
        data: { isActive: false },
      }),
    );
    expect(res.contact.isActive).toBe(false);
  });
});

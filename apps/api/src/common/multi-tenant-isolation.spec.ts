import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PermissionCode, ResidentRelationship, RoleCode } from '@sac/shared-types';
import { PropertiesService } from '../properties/properties.service';
import { ResidentsService } from '../residents/residents.service';
import { UsersService } from '../users/users.service';
import { ResidentialsService, slugifyResidentialName } from '../residentials/residentials.service';
import { AuditService } from '../audit/audit.service';
import { TenantPolicyService } from './policies/tenant-policy.service';
import { RequestUser } from './interfaces/request-user.interface';

describe('Multi-Tenant Isolation & Audit Sanitization', () => {
  const RES_A = '11111111-1111-4111-8111-111111111111';
  const RES_B = '22222222-2222-4222-8222-222222222222';
  const PROP_B = '33333333-3333-4333-8333-333333333333';
  const USER_B = '44444444-4444-4444-8444-444444444444';

  const adminOfResA: RequestUser = {
    userId: 'aaaa1111-1111-4111-8111-111111111111',
    email: 'admin@res-a.com',
    firstName: 'Admin',
    lastName: 'ResA',
    sessionId: 'sess-a',
    isPlatformAdmin: false,
    activeResidentialId: RES_A,
    activeRoles: [RoleCode.ADMIN],
    activePermissions: Object.values(PermissionCode),
    allowedResidentialIds: [RES_A],
  };

  const withRlsMock = <T extends Record<string, unknown>>(mock: T) => {
    (mock as Record<string, unknown>).runWithTenantContext = jest.fn(
      async (_ctx: unknown, cb: (tx: unknown) => Promise<unknown>) => cb(mock),
    );
    return mock;
  };

  it('prevents ADMIN of Residential A from reading or updating a property in Residential B', async () => {
    const prismaMock = withRlsMock({
      property: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    });
    const auditMock = { log: jest.fn() };
    const service = new PropertiesService(
      prismaMock as never,
      auditMock as never,
      new TenantPolicyService(),
    );

    await expect(service.findOne(PROP_B, adminOfResA)).rejects.toThrow(NotFoundException);
    expect(prismaMock.property.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: PROP_B, residentialId: RES_A }),
      }),
    );

    await expect(service.update(PROP_B, { identifier: 'Hack' }, adminOfResA)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('prevents ADMIN of Residential A from linking a resident to a property outside Residential A', async () => {
    const prismaMock = withRlsMock({
      property: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    });
    const auditMock = { log: jest.fn() };
    const service = new ResidentsService(
      prismaMock as never,
      auditMock as never,
      new TenantPolicyService(),
    );

    await expect(
      service.create(
        {
          propertyId: PROP_B,
          userId: USER_B,
          relationship: ResidentRelationship.OWNER,
        },
        adminOfResA,
      ),
    ).rejects.toThrow(NotFoundException);

    expect(prismaMock.property.findFirst).toHaveBeenCalledWith({
      where: { id: PROP_B, residentialId: RES_A },
    });
  });

  it('prevents ADMIN of Residential A from linking a user who is not a member of Residential A', async () => {
    const prismaMock = withRlsMock({
      property: {
        findFirst: jest.fn().mockResolvedValue({ id: 'prop-a', residentialId: RES_A }),
      },
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: USER_B, email: 'user@res-b.com' }),
      },
      residentialMember: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
    });
    const auditMock = { log: jest.fn() };
    const service = new ResidentsService(
      prismaMock as never,
      auditMock as never,
      new TenantPolicyService(),
    );

    await expect(
      service.create(
        {
          propertyId: 'prop-a',
          userId: USER_B,
          relationship: ResidentRelationship.TENANT,
        },
        adminOfResA,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('prevents ADMIN of Residential A from creating a user in Residential B', async () => {
    const prismaMock = {};
    const passwordMock = { hash: jest.fn() };
    const membershipsMock = { upsertMembership: jest.fn() };
    const auditMock = { log: jest.fn() };

    const service = new UsersService(
      prismaMock as never,
      passwordMock as never,
      membershipsMock as never,
      auditMock as never,
      new TenantPolicyService(),
    );

    await expect(
      service.create(
        {
          email: 'target@res-b.com',
          password: 'SacSecure#2026',
          firstName: 'Juan',
          lastName: 'Pérez',
          residentialId: RES_B,
          roles: [RoleCode.RESIDENT],
        },
        adminOfResA,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('prevents ADMIN of Residential A from editing Residential B', async () => {
    const prismaMock = {};
    const passwordMock = {};
    const auditMock = { log: jest.fn() };
    const service = new ResidentialsService(
      prismaMock as never,
      passwordMock as never,
      auditMock as never,
      new TenantPolicyService(),
    );

    await expect(service.update(RES_B, { name: 'Compromised' }, adminOfResA)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('generates clean URL-safe slugs for residential names with Spanish accents', () => {
    expect(slugifyResidentialName('Fraccionamiento Jardines del Ángel #4')).toBe(
      'fraccionamiento-jardines-del-angel-4',
    );
  });

  it('redacts sensitive fields from audit log metadata', () => {
    const auditService = new AuditService({} as never);
    const sanitized = auditService.sanitizeMetadata({
      email: 'admin@sac.com',
      password: 'PlainPassword123',
      nested: { refreshToken: 'secret-token', action: 'ok' },
    });

    expect(sanitized).toEqual({
      email: 'admin@sac.com',
      password: '[REDACTED]',
      nested: { refreshToken: '[REDACTED]', action: 'ok' },
    });
  });
});

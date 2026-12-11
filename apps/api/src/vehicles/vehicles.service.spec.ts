import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { RoleCode, VehicleType } from '@sac/shared-types';
import { normalizeLicensePlate, VehiclesService } from './vehicles.service';
import { TenantPolicyService } from '../common/policies/tenant-policy.service';
import { RequestUser } from '../common/interfaces/request-user.interface';

describe('VehiclesService', () => {
  const RES_A = '11111111-1111-4111-8111-111111111111';
  const PROP_A1 = '22222222-2222-4222-8222-222222222222';
  const PROP_A2 = '33333333-3333-4333-8333-333333333333';
  const PROP_B = '44444444-4444-4444-8444-444444444444';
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

  const residentA1: RequestUser = {
    ...adminA,
    userId: 'resident-a1',
    activeRoles: [RoleCode.RESIDENT],
  };

  const withRlsMock = <T extends Record<string, unknown>>(mock: T) => {
    (mock as Record<string, unknown>).runWithTenantContext = jest.fn(
      async (_ctx: unknown, cb: (tx: unknown) => Promise<unknown>) => cb(mock),
    );
    return mock;
  };

  it('normalizes license plates cleanly', () => {
    expect(normalizeLicensePlate('  gto - 123 - a ')).toBe('GTO-123-A');
    expect(normalizeLicensePlate('abc1234')).toBe('ABC1234');
  });

  it('blocks registering vehicles on a property outside the active residential (404)', async () => {
    const prismaMock = withRlsMock({
      property: { findFirst: jest.fn().mockResolvedValue(null) },
    });
    const service = new VehiclesService(prismaMock as never, { log: jest.fn() } as never, tenantPolicy);

    await expect(
      service.create(
        {
          propertyId: PROP_B,
          ownerUserId: 'resident-a1',
          licensePlate: 'ABC-123',
        },
        adminA,
      ),
    ).rejects.toThrow(NotFoundException);
  });

  it('blocks registering vehicles on an inactive property (400)', async () => {
    const prismaMock = withRlsMock({
      property: {
        findFirst: jest.fn().mockResolvedValue({ id: PROP_A1, residentialId: RES_A, isActive: false }),
      },
    });
    const service = new VehiclesService(prismaMock as never, { log: jest.fn() } as never, tenantPolicy);

    await expect(
      service.create(
        {
          propertyId: PROP_A1,
          ownerUserId: 'resident-a1',
          licensePlate: 'ABC-123',
        },
        adminA,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('prevents RESIDENT from spoofing another ownerUserId or registering in another property', async () => {
    const prismaMock = withRlsMock({
      property: {
        findFirst: jest.fn().mockResolvedValue({ id: PROP_A2, residentialId: RES_A, isActive: true }),
      },
      propertyResident: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    });
    const service = new VehiclesService(prismaMock as never, { log: jest.fn() } as never, tenantPolicy);

    await expect(
      service.create(
        {
          propertyId: PROP_A2,
          ownerUserId: 'other-resident',
          licensePlate: 'ABC-123',
        },
        residentA1,
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      service.create(
        {
          propertyId: PROP_A2,
          licensePlate: 'ABC-123',
        },
        residentA1,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('blocks ADMIN from associating a vehicle to a user who is not an active resident of the property', async () => {
    const prismaMock = withRlsMock({
      property: {
        findFirst: jest.fn().mockResolvedValue({ id: PROP_A1, residentialId: RES_A, isActive: true }),
      },
      propertyResident: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    });
    const service = new VehiclesService(prismaMock as never, { log: jest.fn() } as never, tenantPolicy);

    await expect(
      service.create(
        {
          propertyId: PROP_A1,
          ownerUserId: 'not-resident-of-a1',
          licensePlate: 'XYZ-789',
        },
        adminA,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('prevents duplicate license plates inside the same residential (409)', async () => {
    const prismaMock = withRlsMock({
      property: {
        findFirst: jest.fn().mockResolvedValue({ id: PROP_A1, residentialId: RES_A, isActive: true }),
      },
      propertyResident: {
        findFirst: jest.fn().mockResolvedValue({ id: 'pr-1' }),
      },
      vehicle: {
        findFirst: jest.fn().mockResolvedValue({ id: 'existing-vehicle' }),
      },
    });
    const service = new VehiclesService(prismaMock as never, { log: jest.fn() } as never, tenantPolicy);

    await expect(
      service.create(
        {
          propertyId: PROP_A1,
          ownerUserId: 'resident-a1',
          licensePlate: 'abc-123',
          vehicleType: VehicleType.SUV,
        },
        adminA,
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('prevents RESIDENT from updating a vehicle belonging to another property (403)', async () => {
    const prismaMock = withRlsMock({
      vehicle: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'veh-a2',
          residentialId: RES_A,
          propertyId: PROP_A2,
          ownerUserId: 'resident-a2',
          licensePlate: 'AAA-999',
        }),
      },
      propertyResident: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    });
    const service = new VehiclesService(prismaMock as never, { log: jest.fn() } as never, tenantPolicy);

    await expect(service.update('veh-a2', { color: 'Rojo' }, residentA1)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('softDelete performs logical deactivation preserving vehicle history', async () => {
    const update = jest.fn().mockResolvedValue({
      id: 'veh-1',
      residentialId: RES_A,
      propertyId: PROP_A1,
      ownerUserId: 'resident-a1',
      licensePlate: 'ABC-123',
      vehicleType: VehicleType.CAR,
      brand: 'Honda',
      model: 'Civic',
      color: 'Blanco',
      year: 2024,
      isActive: false,
      property: { id: PROP_A1, identifier: 'Casa 1', type: 'HOUSE' },
      ownerMember: {
        user: {
          id: 'resident-a1',
          email: 'r@a.com',
          firstName: 'Luis',
          lastName: 'Res',
          phone: null,
          isActive: true,
        },
      },
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const prismaMock = withRlsMock({
      vehicle: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'veh-1',
          residentialId: RES_A,
          propertyId: PROP_A1,
          licensePlate: 'ABC-123',
        }),
        update,
      },
    });
    const auditMock = { log: jest.fn() };
    const service = new VehiclesService(prismaMock as never, auditMock as never, tenantPolicy);

    const res = await service.softDelete('veh-1', adminA);
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id_residentialId: { id: 'veh-1', residentialId: RES_A } },
        data: { isActive: false },
      }),
    );
    expect(res.vehicle.isActive).toBe(false);
    expect(auditMock.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'VEHICLE_DEACTIVATED', entityType: 'Vehicle' }),
    );
  });
});

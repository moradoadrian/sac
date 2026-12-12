import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  AccessDeviceStatus,
  AccessDeviceType,
  AccessPointType,
  PermissionCode,
  RoleCode,
} from '@sac/shared-types';
import { RequestUser } from '../common/interfaces/request-user.interface';
import { TenantPolicyService } from '../common/policies/tenant-policy.service';
import { AccessInfrastructureService } from './access-infrastructure.service';

describe('AccessInfrastructureService (Unit)', () => {
  const resA = '11111111-1111-4111-8111-111111111111';
  const adminId = '22222222-2222-4222-8222-222222222222';
  const ap1Id = '33333333-3333-4333-8333-333333333333';
  const ap2Id = '44444444-4444-4444-8444-444444444444';
  const dev1Id = '55555555-5555-4555-8555-555555555555';

  const adminActor: RequestUser = {
    userId: adminId,
    email: 'admin@sac.local',
    firstName: 'Admin',
    lastName: 'Alpha',
    isPlatformAdmin: false,
    sessionId: 'sess-1',
    activeResidentialId: resA,
    allowedResidentialIds: [resA],
    activeRoles: [RoleCode.ADMIN],
    activePermissions: [
      PermissionCode.ACCESS_POINTS_READ,
      PermissionCode.ACCESS_POINTS_CREATE,
      PermissionCode.ACCESS_POINTS_UPDATE,
      PermissionCode.ACCESS_POINTS_MANAGE,
      PermissionCode.ACCESS_DEVICES_READ,
      PermissionCode.ACCESS_DEVICES_CREATE,
      PermissionCode.ACCESS_DEVICES_UPDATE,
      PermissionCode.ACCESS_DEVICES_MANAGE,
    ],
  };

  let prisma: any;
  let auditService: any;
  let service: AccessInfrastructureService;

  const samplePoint = (overrides: Record<string, unknown> = {}) => ({
    id: ap1Id,
    residentialId: resA,
    code: 'NORTH_GATE',
    name: 'Caseta Norte',
    description: 'Acceso vehicular',
    type: AccessPointType.MAIN_GATE,
    isActive: true,
    config: null,
    createdAt: new Date('2026-12-10T18:00:00.000Z'),
    updatedAt: new Date('2026-12-10T18:00:00.000Z'),
    _count: { devices: 0, accessEvents: 0 },
    devices: [],
    ...overrides,
  });

  const sampleDevice = (overrides: Record<string, unknown> = {}) => ({
    id: dev1Id,
    residentialId: resA,
    accessPointId: ap1Id,
    name: 'Escáner QR 1',
    serialNumber: 'DEV-QR-001',
    deviceType: AccessDeviceType.QR_SCANNER,
    operationalStatus: AccessDeviceStatus.OFFLINE,
    isActive: true,
    lastSeenAt: null,
    config: null,
    createdAt: new Date('2026-12-10T18:00:00.000Z'),
    updatedAt: new Date('2026-12-10T18:00:00.000Z'),
    _count: { accessEvents: 0 },
    accessPoint: {
      id: ap1Id,
      code: 'NORTH_GATE',
      name: 'Caseta Norte',
      type: AccessPointType.MAIN_GATE,
      isActive: true,
    },
    ...overrides,
  });

  beforeEach(() => {
    auditService = { log: jest.fn().mockResolvedValue(undefined) };
    prisma = {
      accessPoint: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      accessDevice: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      $transaction: jest.fn(async (arg: any) =>
        typeof arg === 'function' ? arg(prisma) : Promise.all(arg),
      ),
      runWithTenantContext: jest.fn(async (_ctx: unknown, cb: (tx: unknown) => Promise<unknown>) =>
        cb(prisma),
      ),
    };

    service = new AccessInfrastructureService(prisma, auditService, new TenantPolicyService());
  });

  it('creates an access point with auto-generated code and logs audit event', async () => {
    prisma.accessPoint.findFirst.mockResolvedValue(null);
    prisma.accessPoint.create.mockResolvedValue(samplePoint({ code: 'CASETA_NORTE' }));

    const result = await service.createAccessPoint(
      { name: 'Caseta Norte', type: AccessPointType.MAIN_GATE },
      adminActor,
    );

    expect(result.name).toBe('Caseta Norte');
    expect(result.code).toBe('CASETA_NORTE');
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ACCESS_POINT_CREATED',
        residentialId: resA,
      }),
    );
  });

  it('rejects duplicate access point name and forbidden secret keys in config', async () => {
    prisma.accessPoint.findFirst.mockResolvedValueOnce({ id: ap1Id }).mockResolvedValueOnce(null);

    await expect(
      service.createAccessPoint({ name: 'Caseta Norte', type: AccessPointType.MAIN_GATE }, adminActor),
    ).rejects.toThrow(ConflictException);

    await expect(
      service.createAccessPoint(
        {
          name: 'Caseta Sur',
          type: AccessPointType.SERVICE,
          config: { apiKey: 'should-not-be-stored' },
        },
        adminActor,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('updates and deactivates an access point with proper audit actions', async () => {
    prisma.accessPoint.findFirst
      .mockResolvedValueOnce(samplePoint())
      .mockResolvedValueOnce(null);
    prisma.accessPoint.update.mockResolvedValueOnce(samplePoint({ name: 'Caseta Norte 2' }));

    const updated = await service.updateAccessPoint(
      ap1Id,
      { name: 'Caseta Norte 2' },
      adminActor,
    );
    expect(updated.name).toBe('Caseta Norte 2');
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ACCESS_POINT_UPDATED' }),
    );

    prisma.accessPoint.findFirst.mockResolvedValueOnce(samplePoint());
    prisma.accessPoint.update.mockResolvedValueOnce(samplePoint({ isActive: false }));

    const deactivated = await service.toggleAccessPointStatus(
      ap1Id,
      { isActive: false },
      adminActor,
    );
    expect(deactivated.isActive).toBe(false);
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ACCESS_POINT_DEACTIVATED' }),
    );
  });

  it('prevents physical deletion of access point with historical events', async () => {
    prisma.accessPoint.findFirst.mockResolvedValueOnce(
      samplePoint({ _count: { devices: 0, accessEvents: 3 } }),
    );

    await expect(service.removeAccessPoint(ap1Id, adminActor)).rejects.toThrow(ConflictException);
  });

  it('creates a device associated to an active access point and prevents duplicate serials', async () => {
    prisma.accessPoint.findFirst.mockResolvedValueOnce(samplePoint());
    prisma.accessDevice.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    prisma.accessDevice.create.mockResolvedValueOnce(sampleDevice());

    const created = await service.createAccessDevice(
      {
        name: 'Escáner QR 1',
        accessPointId: ap1Id,
        deviceType: AccessDeviceType.QR_SCANNER,
        serialNumber: 'DEV-QR-001',
      },
      adminActor,
    );

    expect(created.serialNumber).toBe('DEV-QR-001');
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ACCESS_DEVICE_CREATED' }),
    );

    // Rechaza si el punto de acceso está inactivo
    prisma.accessPoint.findFirst.mockResolvedValueOnce(samplePoint({ isActive: false }));
    await expect(
      service.createAccessDevice(
        {
          name: 'Escáner QR 2',
          accessPointId: ap1Id,
          deviceType: AccessDeviceType.QR_SCANNER,
        },
        adminActor,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('reassigns a device to another active access point in same residential and audits', async () => {
    prisma.accessDevice.findFirst.mockResolvedValueOnce(sampleDevice());
    prisma.accessPoint.findFirst.mockResolvedValueOnce(
      samplePoint({ id: ap2Id, code: 'PEDESTRIAN_1', name: 'Peatonal Sur' }),
    );
    prisma.accessDevice.update.mockResolvedValueOnce(
      sampleDevice({
        accessPointId: ap2Id,
        accessPoint: {
          id: ap2Id,
          code: 'PEDESTRIAN_1',
          name: 'Peatonal Sur',
          type: AccessPointType.PEDESTRIAN,
          isActive: true,
        },
      }),
    );

    const reassigned = await service.reassignAccessDevice(
      dev1Id,
      { accessPointId: ap2Id },
      adminActor,
    );
    expect(reassigned.accessPointId).toBe(ap2Id);
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ACCESS_DEVICE_REASSIGNED',
        metadata: expect.objectContaining({
          previousAccessPointId: ap1Id,
          newAccessPointId: ap2Id,
        }),
      }),
    );

    // Rechaza reasignación hacia un punto inexistente / de otro residencial
    prisma.accessDevice.findFirst.mockResolvedValueOnce(sampleDevice());
    prisma.accessPoint.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.reassignAccessDevice(dev1Id, { accessPointId: ap2Id }, adminActor),
    ).rejects.toThrow(NotFoundException);
  });

  it('deactivates a device setting operationalStatus to INACTIVE and blocks reactivation under inactive point', async () => {
    prisma.accessDevice.findFirst.mockResolvedValueOnce(sampleDevice());
    prisma.accessDevice.update.mockResolvedValueOnce(
      sampleDevice({ isActive: false, operationalStatus: AccessDeviceStatus.INACTIVE }),
    );

    const deactivated = await service.toggleAccessDeviceStatus(
      dev1Id,
      { isActive: false },
      adminActor,
    );
    expect(deactivated.isActive).toBe(false);
    expect(deactivated.operationalStatus).toBe(AccessDeviceStatus.INACTIVE);
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ACCESS_DEVICE_DEACTIVATED' }),
    );

    // No puede reactivar si el punto padre está inactivo
    prisma.accessDevice.findFirst.mockResolvedValueOnce(
      sampleDevice({
        isActive: false,
        accessPoint: { isActive: false },
      }),
    );
    await expect(
      service.toggleAccessDeviceStatus(dev1Id, { isActive: true }, adminActor),
    ).rejects.toThrow(BadRequestException);
  });
});

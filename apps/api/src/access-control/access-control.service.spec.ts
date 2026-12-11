import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AccessDirection,
  AccessEventResult,
  AccessMethod,
  AccessPointType,
  InvitationStatus,
  InvitationType,
  InvitationValidationCode,
  MembershipStatus,
  PermissionCode,
  PropertyType,
  RoleCode,
} from '@sac/shared-types';
import { RequestUser } from '../common/interfaces/request-user.interface';
import { TenantPolicyService } from '../common/policies/tenant-policy.service';
import { QrTokenService } from '../invitations/qr-token.service';
import { AccessControlService } from './access-control.service';

describe('AccessControlService (Unit)', () => {
  const resId = '11111111-1111-4111-8111-111111111111';
  const otherResId = '22222222-2222-4222-8222-222222222222';
  const guardId = '33333333-3333-4333-8333-333333333333';
  const adminId = '44444444-4444-4444-8444-444444444444';
  const apId = '55555555-5555-4555-8555-555555555555';
  const propId = '66666666-6666-4666-8666-666666666666';
  const visitorId = '77777777-7777-4777-8777-777777777777';
  const invitationId = '88888888-8888-4888-8888-888888888888';
  const entryEventId = '99999999-9999-4999-8999-999999999999';

  const guardActor: RequestUser = {
    userId: guardId,
    email: 'guard@sac.local',
    firstName: 'Guardia',
    lastName: 'Uno',
    isPlatformAdmin: false,
    sessionId: 'sess-1',
    activeResidentialId: resId,
    allowedResidentialIds: [resId],
    activeRoles: [RoleCode.GUARD],
    activePermissions: [
      PermissionCode.ACCESS_EVENTS_CREATE,
      PermissionCode.ACCESS_EVENTS_READ,
      PermissionCode.ACCESS_EVENTS_EXIT,
      PermissionCode.ACCESS_EVENTS_MANUAL,
    ],
  };

  const adminActor: RequestUser = {
    userId: adminId,
    email: 'admin@sac.local',
    firstName: 'Admin',
    lastName: 'Uno',
    isPlatformAdmin: false,
    sessionId: 'sess-2',
    activeResidentialId: resId,
    allowedResidentialIds: [resId],
    activeRoles: [RoleCode.ADMIN],
    activePermissions: [
      PermissionCode.ACCESS_EVENTS_READ,
      PermissionCode.ACCESS_EVENTS_READ_ALL,
    ],
  };

  let prisma: any;
  let invitationsService: any;
  let qrTokenService: QrTokenService;
  let auditService: any;
  let service: AccessControlService;

  const sampleEventRecord = (overrides: Record<string, unknown> = {}) => ({
    id: entryEventId,
    residentialId: resId,
    accessPointId: apId,
    accessDeviceId: null,
    invitationId,
    propertyId: propId,
    visitorId,
    vehicleId: null,
    guardUserId: guardId,
    relatedEntryEventId: null,
    direction: AccessDirection.ENTRY,
    method: AccessMethod.QR,
    result: AccessEventResult.AUTHORIZED,
    licensePlate: 'ABC-123-D',
    manualJustification: null,
    notes: null,
    metadata: null,
    occurredAt: new Date('2026-12-10T18:00:00.000Z'),
    createdAt: new Date('2026-12-10T18:00:00.000Z'),
    residential: { id: resId, name: 'Residencial Alpha' },
    accessPoint: { id: apId, code: 'MAIN_GATE', name: 'Acceso Principal', type: AccessPointType.MAIN_GATE },
    visitor: { id: visitorId, fullName: 'Juan Pérez', phone: '8110001111', documentType: 'INE', documentLast4: '4321' },
    property: { id: propId, identifier: 'Casa A-10', type: PropertyType.HOUSE, street: 'Roble', building: null },
    vehicle: null,
    invitation: {
      id: invitationId,
      type: InvitationType.SINGLE_USE,
      status: InvitationStatus.USED,
      entriesCount: 1,
      maxEntries: 1,
      companionsCount: 1,
      purpose: 'Visita familiar',
    },
    guardMember: {
      user: { id: guardId, firstName: 'Guardia', lastName: 'Uno', email: 'guard@sac.local' },
    },
    exitEvent: null,
    ...overrides,
  });

  beforeEach(() => {
    qrTokenService = new QrTokenService();
    auditService = { log: jest.fn().mockResolvedValue(undefined) };
    invitationsService = {
      validateAndOptionallyConsumeInTx: jest.fn(),
    };
    prisma = {
      residentialMember: {
        findUnique: jest.fn().mockResolvedValue({ userId: guardId, status: MembershipStatus.ACTIVE }),
      },
      accessPoint: {
        findFirst: jest.fn().mockResolvedValue({
          id: apId,
          residentialId: resId,
          code: 'MAIN_GATE',
          name: 'Acceso Principal',
          type: AccessPointType.MAIN_GATE,
          isActive: true,
        }),
        findMany: jest.fn(),
        create: jest.fn(),
      },
      property: {
        findFirst: jest.fn().mockResolvedValue({
          id: propId,
          residentialId: resId,
          identifier: 'Casa A-10',
          isActive: true,
        }),
      },
      vehicle: {
        findFirst: jest.fn(),
      },
      visitor: {
        findFirst: jest.fn().mockResolvedValue({
          id: visitorId,
          residentialId: resId,
          fullName: 'Juan Pérez',
          isActive: true,
        }),
        create: jest.fn(),
      },
      accessEvent: {
        findFirst: jest.fn(),
        create: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
      },
      $queryRaw: jest.fn(),
      $transaction: jest.fn(async (arg: any) => {
        if (typeof arg === 'function') {
          return arg(prisma);
        }
        return Promise.all(arg);
      }),
      runWithTenantContext: jest.fn(async (_ctx: unknown, cb: (tx: unknown) => Promise<unknown>) =>
        cb(prisma),
      ),
    };

    service = new AccessControlService(
      prisma,
      invitationsService,
      qrTokenService,
      auditService,
      new TenantPolicyService(),
    );
  });

  it('registers an authorized QR entry atomically via validateAndOptionallyConsumeInTx', async () => {
    const rawToken = qrTokenService.generate().rawToken;
    invitationsService.validateAndOptionallyConsumeInTx.mockResolvedValue({
      valid: true,
      invitationId,
      propertyId: propId,
      visitorId,
      response: {
        valid: true,
        code: InvitationValidationCode.INVITATION_VALID,
        message: 'Invitación válida y autorizada',
        validatedAt: new Date().toISOString(),
        invitation: {
          id: invitationId,
          type: InvitationType.SINGLE_USE,
          status: InvitationStatus.USED,
          validFrom: new Date().toISOString(),
          validUntil: new Date().toISOString(),
          entriesCount: 1,
          maxEntries: 1,
          remainingEntries: 0,
          companionsCount: 1,
          purpose: 'Visita familiar',
          notes: null,
          visitor: { fullName: 'Juan Pérez', documentType: 'INE', documentLast4: '4321' },
          property: { id: propId, identifier: 'Casa A-10', type: PropertyType.HOUSE, street: 'Roble', building: null },
          resident: { firstName: 'Ana', lastName: 'López' },
          vehicles: [{ id: 'v1', licensePlate: 'ABC-123-D', vehicleType: null, brand: null, model: null, color: null }],
        },
      },
    });
    prisma.accessEvent.create.mockResolvedValue(sampleEventRecord());

    const res = await service.registerQrEntry(
      { token: rawToken, accessPointId: apId },
      guardActor,
    );

    expect(res.authorized).toBe(true);
    expect(res.result).toBe(AccessEventResult.AUTHORIZED);
    expect(invitationsService.validateAndOptionallyConsumeInTx).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        residentialId: resId,
        consume: true,
        preventDuplicateOpenEntry: true,
      }),
    );
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ACCESS_ENTRY_AUTHORIZED',
        residentialId: resId,
      }),
    );
    // Nunca almacenar token en claro ni hash en auditoría
    const auditPayload = JSON.stringify(auditService.log.mock.calls[0][0]);
    expect(auditPayload).not.toContain(rawToken);
  });

  it('records a denied access event without consuming invitation when QR is expired', async () => {
    invitationsService.validateAndOptionallyConsumeInTx.mockResolvedValue({
      valid: false,
      invitationId,
      propertyId: propId,
      visitorId,
      response: {
        valid: false,
        code: InvitationValidationCode.INVITATION_EXPIRED,
        message: 'La invitación ha vencido',
        validatedAt: new Date().toISOString(),
      },
    });
    prisma.accessEvent.create.mockResolvedValue(
      sampleEventRecord({ result: AccessEventResult.EXPIRED }),
    );

    const res = await service.registerQrEntry(
      { token: 'expired_token_value_1234567890', accessPointId: apId },
      guardActor,
    );

    expect(res.authorized).toBe(false);
    expect(res.result).toBe(AccessEventResult.EXPIRED);
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ACCESS_DENIED' }),
    );
  });

  it('rejects QR entry if access point does not exist or is inactive', async () => {
    prisma.accessPoint.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.registerQrEntry({ token: 'some_token_value_1234567890', accessPointId: apId }, guardActor),
    ).rejects.toThrow(NotFoundException);

    prisma.accessPoint.findFirst.mockResolvedValueOnce({
      id: apId,
      residentialId: resId,
      isActive: false,
    });
    await expect(
      service.registerQrEntry({ token: 'some_token_value_1234567890', accessPointId: apId }, guardActor),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects operation when guard has no active membership in active residential', async () => {
    prisma.residentialMember.findUnique.mockResolvedValueOnce({
      userId: guardId,
      status: MembershipStatus.SUSPENDED,
    });

    await expect(
      service.registerQrEntry({ token: 'some_token_value_1234567890', accessPointId: apId }, guardActor),
    ).rejects.toThrow(ForbiddenException);
  });

  it('registers a valid exit linked to an open authorized entry', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([
      {
        id: entryEventId,
        residential_id: resId,
        direction: AccessDirection.ENTRY,
        result: AccessEventResult.AUTHORIZED,
        method: AccessMethod.QR,
        invitation_id: invitationId,
        property_id: propId,
        visitor_id: visitorId,
        vehicle_id: null,
        license_plate: 'ABC-123-D',
        occurred_at: new Date('2026-12-10T18:00:00.000Z'),
      },
    ]);
    prisma.accessEvent.findFirst.mockResolvedValueOnce(null);
    prisma.accessEvent.create.mockResolvedValueOnce(
      sampleEventRecord({
        id: 'exit-event-1',
        direction: AccessDirection.EXIT,
        relatedEntryEventId: entryEventId,
      }),
    );

    const exit = await service.registerExit({ entryEventId, accessPointId: apId }, guardActor);
    expect(exit.direction).toBe(AccessDirection.EXIT);
    expect(exit.relatedEntryEventId).toBe(entryEventId);
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ACCESS_EXIT_REGISTERED' }),
    );
  });

  it('rejects duplicate exit with ConflictException (service check and P2002 fallback)', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([
      {
        id: entryEventId,
        residential_id: resId,
        direction: AccessDirection.ENTRY,
        result: AccessEventResult.AUTHORIZED,
        method: AccessMethod.QR,
        invitation_id: invitationId,
        property_id: propId,
        visitor_id: visitorId,
        vehicle_id: null,
        license_plate: null,
        occurred_at: new Date(),
      },
    ]);
    prisma.accessEvent.findFirst.mockResolvedValueOnce({ id: 'existing-exit-id' });

    await expect(
      service.registerExit({ entryEventId, accessPointId: apId }, guardActor),
    ).rejects.toThrow(ConflictException);

    // También convertir P2002 de índice único compuesto en ConflictException
    prisma.$queryRaw.mockResolvedValueOnce([
      {
        id: entryEventId,
        residential_id: resId,
        direction: AccessDirection.ENTRY,
        result: AccessEventResult.AUTHORIZED,
        method: AccessMethod.QR,
        invitation_id: invitationId,
        property_id: propId,
        visitor_id: visitorId,
        vehicle_id: null,
        license_plate: null,
        occurred_at: new Date(),
      },
    ]);
    prisma.accessEvent.findFirst.mockResolvedValueOnce(null);
    prisma.accessEvent.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: '6.19.3',
      }),
    );

    await expect(
      service.registerExit({ entryEventId, accessPointId: apId }, guardActor),
    ).rejects.toThrow(ConflictException);
  });

  it('registers manual access with mandatory justification and no fake invitation', async () => {
    prisma.accessEvent.findFirst.mockResolvedValueOnce(null);
    prisma.accessEvent.create.mockResolvedValueOnce(
      sampleEventRecord({
        invitationId: null,
        invitation: null,
        method: AccessMethod.MANUAL,
        manualJustification: 'Confirmación telefónica con residente',
      }),
    );

    const res = await service.registerManualEntry(
      {
        accessPointId: apId,
        propertyId: propId,
        visitorId,
        manualJustification: 'Confirmación telefónica con residente',
      },
      guardActor,
    );

    expect(res.method).toBe(AccessMethod.MANUAL);
    expect(res.invitationId).toBeNull();
    expect(res.manualJustification).toBe('Confirmación telefónica con residente');
    expect(auditService.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'ACCESS_MANUAL_AUTHORIZED' }),
    );
  });

  it('rejects manual access when justification is missing or too short', async () => {
    await expect(
      service.registerManualEntry(
        {
          accessPointId: apId,
          propertyId: propId,
          visitorId,
          manualJustification: '   ',
        },
        guardActor,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('blocks ADMIN from querying admin events of another residential via query param', async () => {
    await expect(
      service.listAdminEvents({ residentialId: otherResId }, adminActor),
    ).rejects.toThrow(ForbiddenException);
  });

  it('restricts resident access history strictly to authorized properties', async () => {
    const residentActor: RequestUser = {
      userId: 'resident-1',
      email: 'res@sac.local',
      firstName: 'Ana',
      lastName: 'Residente',
      isPlatformAdmin: false,
      sessionId: 'sess-res',
      activeResidentialId: resId,
      allowedResidentialIds: [resId],
      activeRoles: [RoleCode.RESIDENT],
      activePermissions: [PermissionCode.RESIDENT_ACCESS_HISTORY_READ],
    };

    prisma.propertyResident = {
      findMany: jest.fn().mockResolvedValue([{ propertyId: propId }]),
    };

    // Intento de consultar otra vivienda por propertyId -> 403 Forbidden
    await expect(
      service.listResidentAccessHistory(
        { propertyId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' },
        residentActor,
      ),
    ).rejects.toThrow(ForbiddenException);

    // Consulta de su propia vivienda -> permitido y acotado a AUTHORIZED
    prisma.accessEvent.findMany.mockResolvedValueOnce([sampleEventRecord()]);
    prisma.accessEvent.count.mockResolvedValueOnce(1);

    const history = await service.listResidentAccessHistory({ propertyId: propId }, residentActor);
    expect(history.total).toBe(1);
    expect(prisma.accessEvent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          residentialId: resId,
          propertyId: propId,
          result: AccessEventResult.AUTHORIZED,
        }),
      }),
    );
  });
});

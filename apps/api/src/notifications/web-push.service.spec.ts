import { ConflictException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  MembershipStatus,
  NotificationDto,
  NotificationType,
  PermissionCode,
  RoleCode,
} from '@sac/shared-types';
import { RequestUser } from '../common/interfaces/request-user.interface';
import { TenantPolicyService } from '../common/policies/tenant-policy.service';
import { SessionRevocationService } from '../common/policies/session-revocation.service';
import { PushDeliveryTransport, WebPushService } from './web-push.service';

describe('WebPushService (Unit)', () => {
  const resA = '11111111-1111-4111-8111-111111111111';
  const userA = '22222222-2222-4222-8222-222222222222';
  const userB = '33333333-3333-4333-8333-333333333333';
  const subId = '44444444-4444-4444-8444-444444444444';

  const actorA: RequestUser = {
    userId: userA,
    email: 'a@sac.local',
    firstName: 'Ana',
    lastName: 'Alpha',
    sessionId: 'sess-a',
    isPlatformAdmin: false,
    activeResidentialId: resA,
    allowedResidentialIds: [resA],
    activeRoles: [RoleCode.RESIDENT],
    activePermissions: [
      PermissionCode.NOTIFICATIONS_READ,
      PermissionCode.NOTIFICATIONS_UPDATE,
    ],
  };

  let prisma: any;
  let auditService: any;
  let configService: any;
  let transport: jest.Mocked<PushDeliveryTransport>;
  let service: WebPushService;

  const sampleRecord = (overrides: Record<string, unknown> = {}) => ({
    id: subId,
    userId: userA,
    residentialId: resA,
    endpoint: 'https://push.sac-test.local/sub/device-1',
    p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
    auth: 'tBHItJI5svbpez7KI4CCXg',
    userAgent: 'TestBrowser/1.0',
    lastUsedAt: null,
    revokedAt: null,
    createdAt: new Date('2026-12-10T18:00:00.000Z'),
    updatedAt: new Date('2026-12-10T18:00:00.000Z'),
    ...overrides,
  });

  const sampleNotification: NotificationDto = {
    id: 'notif-1',
    residentialId: resA,
    userId: userA,
    propertyId: 'prop-1',
    accessEventId: 'evt-1',
    type: NotificationType.VISITOR_ARRIVED,
    title: 'Visitante ingresó al residencial',
    message: 'Carlos ingresó a Casa A-1 mediante código QR.',
    isRead: false,
    readAt: null,
    metadata: null,
    createdAt: new Date('2026-12-10T18:00:00.000Z').toISOString(),
  };

  beforeEach(() => {
    auditService = { log: jest.fn().mockResolvedValue(undefined) };
    configService = {
      get: jest.fn().mockReturnValue(undefined),
    } as unknown as ConfigService;

    prisma = {
      residentialMember: {
        findUnique: jest.fn().mockResolvedValue({ status: MembershipStatus.ACTIVE }),
      },
      pushSubscription: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        deleteMany: jest.fn().mockResolvedValue({ count: 3 }),
      },
      runWithTenantContext: jest.fn(async (_ctx: unknown, cb: (tx: unknown) => Promise<unknown>) =>
        cb(prisma),
      ),
    };

    transport = {
      isReady: jest.fn().mockReturnValue(true),
      send: jest.fn().mockResolvedValue({ statusCode: 201 }),
    };

    service = new WebPushService(
      prisma,
      configService,
      auditService,
      new TenantPolicyService(),
      new SessionRevocationService(),
      transport,
    );
  });

  it('registers a push subscription without exposing cryptographic keys or endpoint in response/audit', async () => {
    prisma.pushSubscription.findUnique.mockResolvedValueOnce(null);
    prisma.pushSubscription.create.mockResolvedValueOnce(sampleRecord());

    const res = await service.registerSubscription(
      {
        endpoint: 'https://push.sac-test.local/sub/device-1',
        keys: {
          p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
          auth: 'tBHItJI5svbpez7KI4CCXg',
        },
      },
      actorA,
    );

    expect(res.id).toBe(subId);
    expect(res.endpointHost).toBe('push.sac-test.local');
    expect((res as any).p256dh).toBeUndefined();
    expect((res as any).auth).toBeUndefined();
    expect((res as any).endpoint).toBeUndefined();

    const auditDump = JSON.stringify(auditService.log.mock.calls[0][0]);
    expect(auditDump).not.toContain('/sub/device-1');
    expect(auditDump).not.toContain('tBHItJI5svbpez7KI4CCXg');
  });

  it('updates idempotently for same user and rejects active endpoint belonging to another user', async () => {
    // Mismo usuario -> reactiva/actualiza sin duplicar
    prisma.pushSubscription.findUnique.mockResolvedValueOnce(sampleRecord());
    prisma.pushSubscription.update.mockResolvedValueOnce(sampleRecord());

    const updated = await service.registerSubscription(
      {
        endpoint: 'https://push.sac-test.local/sub/device-1',
        keys: {
          p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
          auth: 'tBHItJI5svbpez7KI4CCXg',
        },
      },
      actorA,
    );
    expect(updated.id).toBe(subId);
    expect(prisma.pushSubscription.create).not.toHaveBeenCalled();

    // Otro usuario con endpoint activo -> ConflictException
    prisma.pushSubscription.findUnique.mockResolvedValueOnce(
      sampleRecord({ userId: userB, revokedAt: null }),
    );
    await expect(
      service.registerSubscription(
        {
          endpoint: 'https://push.sac-test.local/sub/device-1',
          keys: {
            p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
            auth: 'tBHItJI5svbpez7KI4CCXg',
          },
        },
        actorA,
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('revokes own subscription and throws NotFoundException for another user subscription', async () => {
    prisma.pushSubscription.findFirst.mockResolvedValueOnce(sampleRecord());
    prisma.pushSubscription.update.mockResolvedValueOnce(sampleRecord({ revokedAt: new Date() }));

    const revoked = await service.revokeSubscription(subId, actorA);
    expect(revoked).toEqual({ revoked: true, id: subId });

    prisma.pushSubscription.findFirst.mockResolvedValueOnce(null);
    await expect(service.revokeSubscription(subId, actorA)).rejects.toThrow(NotFoundException);
  });

  it('delivers push notification and updates lastUsedAt', async () => {
    prisma.pushSubscription.findMany.mockResolvedValueOnce([sampleRecord()]);
    prisma.pushSubscription.update.mockResolvedValueOnce(sampleRecord({ lastUsedAt: new Date() }));

    const outcome = await service.dispatchNotification(sampleNotification);
    expect(outcome).toEqual({ attempted: 1, delivered: 1, revoked: 0, failed: 0 });
    expect(transport.send).toHaveBeenCalledTimes(1);

    const sentPayload = JSON.parse(transport.send.mock.calls[0][1]);
    expect(sentPayload.notificationId).toBe(sampleNotification.id);
    expect(sentPayload.tag).toBe(sampleNotification.id);
    expect(sentPayload.url).toBe('/my-access-history');
  });

  it('automatically revokes expired subscription on HTTP 410 Gone and isolates provider 500 errors', async () => {
    // Caso 410 Gone -> revoca automáticamente
    prisma.pushSubscription.findMany.mockResolvedValueOnce([sampleRecord()]);
    prisma.pushSubscription.update.mockResolvedValueOnce(sampleRecord({ revokedAt: new Date() }));
    transport.send.mockRejectedValueOnce({ statusCode: 410 });

    const expiredOutcome = await service.dispatchNotification(sampleNotification);
    expect(expiredOutcome).toEqual({ attempted: 1, delivered: 0, revoked: 1, failed: 0 });
    expect(prisma.pushSubscription.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: subId },
        data: expect.objectContaining({ revokedAt: expect.any(Date) }),
      }),
    );

    // Caso 500 del proveedor -> reintenta una vez y absorbe error sin lanzar excepción
    prisma.pushSubscription.findMany.mockResolvedValueOnce([sampleRecord()]);
    transport.send.mockRejectedValue({ statusCode: 500 });

    const failedOutcome = await service.dispatchNotification(sampleNotification);
    expect(failedOutcome).toEqual({ attempted: 1, delivered: 0, revoked: 0, failed: 1 });
  });

  it('purgeRevokedSubscriptions elimina únicamente suscripciones revocadas antiguas', async () => {
    const purged = await service.purgeRevokedSubscriptions(30);
    expect(purged).toBe(3);
    expect(prisma.pushSubscription.deleteMany).toHaveBeenCalledWith({
      where: {
        revokedAt: { not: null, lt: expect.any(Date) },
      },
    });
  });
});

import { NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AccessMethod,
  NotificationType,
  PermissionCode,
  RoleCode,
} from '@sac/shared-types';
import { RequestUser } from '../common/interfaces/request-user.interface';
import { TenantPolicyService } from '../common/policies/tenant-policy.service';
import { NotificationsService } from './notifications.service';

describe('NotificationsService (Unit)', () => {
  const resId = '11111111-1111-4111-8111-111111111111';
  const userId = '22222222-2222-4222-8222-222222222222';
  const propId = '33333333-3333-4333-8333-333333333333';
  const eventId = '44444444-4444-4444-8444-444444444444';
  const notifId = '55555555-5555-4555-8555-555555555555';

  const residentActor: RequestUser = {
    userId,
    email: 'resident@sac.local',
    firstName: 'Ana',
    lastName: 'Torres',
    isPlatformAdmin: false,
    sessionId: 'sess-1',
    activeResidentialId: resId,
    allowedResidentialIds: [resId],
    activeRoles: [RoleCode.RESIDENT],
    activePermissions: [
      PermissionCode.NOTIFICATIONS_READ,
      PermissionCode.NOTIFICATIONS_UPDATE,
    ],
  };

  let prisma: any;
  let gateway: any;
  let service: NotificationsService;

  const sampleNotification = (overrides: Record<string, unknown> = {}) => ({
    id: notifId,
    residentialId: resId,
    userId,
    propertyId: propId,
    accessEventId: eventId,
    type: NotificationType.VISITOR_ARRIVED,
    title: 'Visitante ingresó al residencial',
    message: 'Juan ingresó a Casa A-1 mediante código QR.',
    isRead: false,
    readAt: null,
    metadata: { method: AccessMethod.QR },
    property: { id: propId, identifier: 'Casa A-1' },
    createdAt: new Date('2026-12-10T18:00:00.000Z'),
    ...overrides,
  });

  beforeEach(() => {
    gateway = {
      emitNotificationCreated: jest.fn().mockResolvedValue(undefined),
      emitNotificationsRead: jest.fn().mockResolvedValue(undefined),
    };
    prisma = {
      propertyResident: {
        findMany: jest.fn(),
      },
      notification: {
        create: jest.fn(),
        findMany: jest.fn(),
        findFirst: jest.fn(),
        findFirstOrThrow: jest.fn(),
        count: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      $transaction: jest.fn(async (arg: any) =>
        typeof arg === 'function' ? arg(prisma) : Promise.all(arg),
      ),
      runWithTenantContext: jest.fn(async (_ctx: unknown, cb: (tx: unknown) => Promise<unknown>) =>
        cb(prisma),
      ),
    };
    service = new NotificationsService(prisma, new TenantPolicyService(), gateway);
  });

  it('persists notifications in transaction for active property residents and ignores P2002 duplicates', async () => {
    prisma.propertyResident.findMany.mockResolvedValueOnce([
      { userId },
      { userId: 'other-resident-id' },
    ]);
    prisma.notification.create
      .mockResolvedValueOnce(sampleNotification())
      .mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: '6.19.3',
        }),
      );

    const created = await service.createForAccessEventInTx(prisma, {
      residentialId: resId,
      propertyId: propId,
      propertyIdentifier: 'Casa A-1',
      accessEventId: eventId,
      visitorName: 'Juan',
      method: AccessMethod.QR,
      type: NotificationType.VISITOR_ARRIVED,
      now: new Date(),
    });

    expect(created).toHaveLength(1);
    expect(created[0].type).toBe(NotificationType.VISITOR_ARRIVED);
    expect(created[0].userId).toBe(userId);
  });

  it('marks own notification as read and emits notifications.read; rejects foreign notification', async () => {
    prisma.notification.findFirst.mockResolvedValueOnce(sampleNotification());
    prisma.notification.update.mockResolvedValueOnce(
      sampleNotification({ isRead: true, readAt: new Date() }),
    );
    prisma.notification.count.mockResolvedValueOnce(0);

    const updated = await service.markAsRead(notifId, residentActor);
    expect(updated.isRead).toBe(true);
    expect(gateway.emitNotificationsRead).toHaveBeenCalledWith(
      userId,
      resId,
      expect.objectContaining({ notificationId: notifId, unreadCount: 0, all: false }),
    );

    // Notificación de otro usuario o residencial -> 404
    prisma.notification.findFirst.mockResolvedValueOnce(null);
    await expect(service.markAsRead(notifId, residentActor)).rejects.toThrow(NotFoundException);
  });

  it('marks all notifications as read for current user and emits sync event', async () => {
    prisma.notification.updateMany.mockResolvedValueOnce({ count: 3 });

    const res = await service.markAllAsRead(residentActor);
    expect(res).toEqual({ updatedCount: 3, unreadCount: 0 });
    expect(gateway.emitNotificationsRead).toHaveBeenCalledWith(
      userId,
      resId,
      expect.objectContaining({ all: true, unreadCount: 0 }),
    );
  });
});

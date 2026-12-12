import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AccessMethod,
  MembershipStatus,
  NotificationDto,
  NotificationType,
} from '@sac/shared-types';
import { PrismaService } from '../common/prisma/prisma.service';
import { TenantPolicyService } from '../common/policies/tenant-policy.service';
import { RequestUser } from '../common/interfaces/request-user.interface';
import { AccessEventsGateway } from '../access-control/access-events.gateway';
import { QueryNotificationsDto } from './dto/notifications.dto';
import { WebPushService } from './web-push.service';

export interface CreateAccessNotificationTxParams {
  residentialId: string;
  propertyId: string | null;
  propertyIdentifier: string | null;
  accessEventId: string;
  visitorName: string | null;
  method: AccessMethod;
  type: NotificationType.VISITOR_ARRIVED | NotificationType.VISITOR_LEFT;
  now: Date;
}

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantPolicy: TenantPolicyService,
    @Optional() private readonly gateway?: AccessEventsGateway,
    @Optional() private readonly webPushService?: WebPushService,
  ) {}

  /**
   * Persiste notificaciones dentro de la MISMA transacción PostgreSQL que el AccessEvent.
   * Si la transacción hace rollback, ninguna notificación persiste y nada se emite por WebSocket.
   * La restricción UNIQUE(residential_id, user_id, access_event_id, type) impide duplicados.
   */
  async createForAccessEventInTx(
    tx: Prisma.TransactionClient,
    params: CreateAccessNotificationTxParams,
  ): Promise<NotificationDto[]> {
    const {
      residentialId,
      propertyId,
      propertyIdentifier,
      accessEventId,
      visitorName,
      method,
      type,
      now,
    } = params;

    if (!propertyId) {
      return [];
    }

    const recipients = await tx.propertyResident.findMany({
      where: {
        residentialId,
        propertyId,
        isActive: true,
        member: {
          status: MembershipStatus.ACTIVE,
          user: { isActive: true },
        },
        AND: [
          { OR: [{ validFrom: null }, { validFrom: { lte: now } }] },
          { OR: [{ validUntil: null }, { validUntil: { gte: now } }] },
        ],
      },
      select: { userId: true },
    });

    const uniqueUserIds = Array.from(new Set(recipients.map((r) => r.userId)));
    if (uniqueUserIds.length === 0) {
      return [];
    }

    const displayVisitor = visitorName?.trim() || 'Un visitante';
    const displayProperty = propertyIdentifier?.trim() || 'tu vivienda';
    const methodLabel = method === AccessMethod.MANUAL ? 'acceso manual autorizado' : 'código QR';

    const title =
      type === NotificationType.VISITOR_ARRIVED
        ? 'Visitante ingresó al residencial'
        : 'Visitante salió del residencial';

    const message =
      type === NotificationType.VISITOR_ARRIVED
        ? `${displayVisitor} ingresó a ${displayProperty} mediante ${methodLabel}.`
        : `${displayVisitor} registró su salida de ${displayProperty}.`;

    const created: NotificationDto[] = [];

    for (const userId of uniqueUserIds) {
      try {
        const record = await tx.notification.create({
          data: {
            residentialId,
            userId,
            propertyId,
            accessEventId,
            type,
            title,
            message,
            isRead: false,
            metadata: {
              method,
              visitorName: displayVisitor,
              propertyIdentifier: displayProperty,
            },
          },
          include: this.notificationInclude,
        });
        created.push(this.mapNotification(record));
      } catch (err) {
        // Protección idempotente frente a duplicado UNIQUE(residential_id, user_id, access_event_id, type)
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          continue;
        }
        throw err;
      }
    }

    return created;
  }

  /**
   * Emite por WebSocket y despacha Web Push para cada notificación ya persistida (POST-COMMIT).
   * Los errores de Web Push quedan aislados y nunca revierten la operación de acceso.
   */
  async publishPersistedNotifications(notifications: NotificationDto[]): Promise<void> {
    if (notifications.length === 0) return;
    for (const notification of notifications) {
      if (this.gateway) {
        await this.gateway.emitNotificationCreated(notification);
      }
      if (this.webPushService) {
        try {
          await this.webPushService.dispatchNotification(notification);
        } catch {
          // Aislamiento estricto: un fallo de Push jamás afecta el acceso ni el historial persistente
        }
      }
    }
  }

  async listForUser(query: QueryNotificationsDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.NotificationWhereInput = {
      residentialId,
      userId: actor.userId,
      ...(query.unreadOnly ? { isRead: false } : {}),
      ...(query.type ? { type: query.type } : {}),
    };

    const [items, total, unreadCount] = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) =>
        Promise.all([
          tx.notification.findMany({
            where,
            include: this.notificationInclude,
            orderBy: { createdAt: 'desc' },
            skip,
            take: limit,
          }),
          tx.notification.count({ where }),
          tx.notification.count({
            where: { residentialId, userId: actor.userId, isRead: false },
          }),
        ]),
    );

    return {
      items: items.map((n) => this.mapNotification(n)),
      total,
      unreadCount,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async getUnreadCount(actor: RequestUser): Promise<{ unreadCount: number }> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const unreadCount = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) =>
        tx.notification.count({
          where: {
            residentialId,
            userId: actor.userId,
            isRead: false,
          },
        }),
    );
    return { unreadCount };
  }

  async markAsRead(id: string, actor: RequestUser): Promise<NotificationDto> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const now = new Date();

    const { updated, unreadCount } = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const existing = await tx.notification.findFirst({
          where: { id, residentialId, userId: actor.userId },
        });
        if (!existing) {
          throw new NotFoundException(
            'Notificación no encontrada para este usuario en el residencial activo',
          );
        }

        const saved = existing.isRead
          ? await tx.notification.findFirstOrThrow({
              where: { id, residentialId, userId: actor.userId },
              include: this.notificationInclude,
            })
          : await tx.notification.update({
              where: { id },
              data: { isRead: true, readAt: now },
              include: this.notificationInclude,
            });

        const remainingUnread = await tx.notification.count({
          where: { residentialId, userId: actor.userId, isRead: false },
        });

        return { updated: saved, unreadCount: remainingUnread };
      },
    );

    await this.gateway?.emitNotificationsRead(actor.userId, residentialId, {
      notificationId: updated.id,
      all: false,
      unreadCount,
      readAt: (updated.readAt ?? now).toISOString(),
    });

    return this.mapNotification(updated);
  }

  async markAllAsRead(actor: RequestUser): Promise<{ updatedCount: number; unreadCount: number }> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const now = new Date();

    const result = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) =>
        tx.notification.updateMany({
          where: {
            residentialId,
            userId: actor.userId,
            isRead: false,
          },
          data: {
            isRead: true,
            readAt: now,
          },
        }),
    );

    await this.gateway?.emitNotificationsRead(actor.userId, residentialId, {
      notificationId: null,
      all: true,
      unreadCount: 0,
      readAt: now.toISOString(),
    });

    return { updatedCount: result.count, unreadCount: 0 };
  }

  private readonly notificationInclude = {
    property: {
      select: {
        id: true,
        identifier: true,
      },
    },
  } satisfies Prisma.NotificationInclude;

  private mapNotification(
    n: Prisma.NotificationGetPayload<{ include: NotificationsService['notificationInclude'] }>,
  ): NotificationDto {
    return {
      id: n.id,
      residentialId: n.residentialId,
      userId: n.userId,
      propertyId: n.propertyId,
      accessEventId: n.accessEventId,
      type: n.type as NotificationType,
      title: n.title,
      message: n.message,
      isRead: n.isRead,
      readAt: n.readAt ? n.readAt.toISOString() : null,
      metadata: (n.metadata as Record<string, unknown> | null) ?? null,
      property: n.property ?? null,
      createdAt: n.createdAt.toISOString(),
    };
  }
}

import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import webpush from 'web-push';
import {
  MembershipStatus,
  NotificationDto,
  NotificationType,
  PushSubscriptionDto,
  WebPushPublicConfigDto,
} from '@sac/shared-types';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { TenantPolicyService } from '../common/policies/tenant-policy.service';
import { SessionRevocationService } from '../common/policies/session-revocation.service';
import { RequestUser } from '../common/interfaces/request-user.interface';
import { RegisterPushSubscriptionDto } from './dto/push.dto';

export interface WebPushPayload {
  notificationId: string;
  type: NotificationType;
  title: string;
  body: string;
  tag: string;
  url: string;
  occurredAt: string;
}

export interface WebPushDeliveryTarget {
  id: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export interface PushDeliveryTransport {
  isReady(): boolean;
  send(target: WebPushDeliveryTarget, payload: string): Promise<{ statusCode: number }>;
}

export const PUSH_DELIVERY_TRANSPORT = 'PUSH_DELIVERY_TRANSPORT';

const ELIGIBLE_PUSH_TYPES = new Set<NotificationType>([
  NotificationType.VISITOR_ARRIVED,
  NotificationType.VISITOR_LEFT,
  NotificationType.SYSTEM,
]);

export function extractSafeEndpointHost(endpoint: string): string {
  try {
    return new URL(endpoint).host;
  } catch {
    return 'unknown-push-host';
  }
}

@Injectable()
export class WebPushService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WebPushService.name);
  private vapidPublicKey: string | null = null;
  private vapidConfigured = false;
  private unsubscribeRevocation: (() => void) | null = null;
  private transport: PushDeliveryTransport;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly auditService: AuditService,
    private readonly tenantPolicy: TenantPolicyService,
    @Optional() private readonly sessionRevocation?: SessionRevocationService,
    @Optional() @Inject(PUSH_DELIVERY_TRANSPORT) customTransport?: PushDeliveryTransport,
  ) {
    this.configureVapid();
    this.transport = customTransport ?? this.createDefaultTransport();
  }

  onModuleInit(): void {
    if (this.sessionRevocation) {
      this.unsubscribeRevocation = this.sessionRevocation.register({
        onSessionRevoked: () => {
          // La revocación de un dispositivo puntual la gestiona el cliente al hacer logout;
          // no revocamos otros dispositivos del mismo usuario.
        },
        onUserSessionsRevoked: async (userId) => {
          await this.revokeAllForUser(userId);
        },
      });
    }
  }

  onModuleDestroy(): void {
    this.unsubscribeRevocation?.();
    this.unsubscribeRevocation = null;
  }

  /**
   * Permite inyectar un proveedor de pruebas controlado sin desactivar guards ni simular BD.
   */
  setTransportForTesting(transport: PushDeliveryTransport): void {
    this.transport = transport;
  }

  getPublicConfig(): WebPushPublicConfigDto {
    return {
      enabled: this.vapidConfigured,
      vapidPublicKey: this.vapidConfigured ? this.vapidPublicKey : null,
    };
  }

  async registerSubscription(
    dto: RegisterPushSubscriptionDto,
    actor: RequestUser,
    fallbackUserAgent?: string,
  ): Promise<PushSubscriptionDto> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    await this.assertActiveMembershipIfRequired(residentialId, actor);

    const endpoint = dto.endpoint.trim();
    const p256dh = dto.keys.p256dh.trim();
    const auth = dto.keys.auth.trim();
    const userAgent = (dto.userAgent?.trim() || fallbackUserAgent?.trim() || null)?.slice(0, 255) ?? null;

    const existing = await this.prisma.pushSubscription.findUnique({
      where: { endpoint },
    });

    if (existing && existing.userId !== actor.userId && existing.revokedAt === null) {
      throw new ConflictException(
        'Este endpoint de notificación Push ya pertenece a otra cuenta activa',
      );
    }

    const record = existing
      ? await this.prisma.pushSubscription.update({
          where: { id: existing.id },
          data: {
            userId: actor.userId,
            residentialId,
            p256dh,
            auth,
            userAgent,
            revokedAt: null,
          },
        })
      : await this.prisma.pushSubscription.create({
          data: {
            userId: actor.userId,
            residentialId,
            endpoint,
            p256dh,
            auth,
            userAgent,
          },
        });

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'PUSH_SUBSCRIPTION_REGISTERED',
      entityType: 'PushSubscription',
      entityId: record.id,
      metadata: {
        endpointHost: extractSafeEndpointHost(record.endpoint),
        reactivated: Boolean(existing),
      },
    });

    return this.mapSubscription(record);
  }

  async listUserSubscriptions(actor: RequestUser): Promise<PushSubscriptionDto[]> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const items = await this.prisma.pushSubscription.findMany({
      where: {
        userId: actor.userId,
        residentialId,
        revokedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });
    return items.map((s) => this.mapSubscription(s));
  }

  async revokeSubscription(id: string, actor: RequestUser): Promise<{ revoked: true; id: string }> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const existing = await this.prisma.pushSubscription.findFirst({
      where: {
        id,
        userId: actor.userId,
        residentialId,
        revokedAt: null,
      },
    });
    if (!existing) {
      throw new NotFoundException(
        'Suscripción Push no encontrada o no pertenece a este usuario en el residencial activo',
      );
    }

    await this.prisma.pushSubscription.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
    });

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'PUSH_SUBSCRIPTION_REVOKED',
      entityType: 'PushSubscription',
      entityId: existing.id,
      metadata: {
        endpointHost: extractSafeEndpointHost(existing.endpoint),
      },
    });

    return { revoked: true, id: existing.id };
  }

  async revokeByEndpoint(
    endpoint: string,
    actor: RequestUser,
  ): Promise<{ revoked: true; id: string }> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const existing = await this.prisma.pushSubscription.findFirst({
      where: {
        endpoint: endpoint.trim(),
        userId: actor.userId,
        residentialId,
        revokedAt: null,
      },
    });
    if (!existing) {
      throw new NotFoundException('Suscripción Push no encontrada para este dispositivo');
    }

    await this.prisma.pushSubscription.update({
      where: { id: existing.id },
      data: { revokedAt: new Date() },
    });

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'PUSH_SUBSCRIPTION_REVOKED',
      entityType: 'PushSubscription',
      entityId: existing.id,
      metadata: {
        endpointHost: extractSafeEndpointHost(existing.endpoint),
      },
    });

    return { revoked: true, id: existing.id };
  }

  async revokeAllForUser(userId: string): Promise<number> {
    const res = await this.prisma.pushSubscription.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return res.count;
  }

  /**
   * Mantenimiento programado: elimina suscripciones revocadas/expiradas con antigüedad
   * superior a `olderThanDays` días para evitar crecimiento innecesario de la tabla.
   * Nunca toca suscripciones activas (`revokedAt IS NULL`).
   */
  async purgeRevokedSubscriptions(olderThanDays = 30): Promise<number> {
    const safeDays = Math.max(1, Math.floor(olderThanDays));
    const cutoff = new Date(Date.now() - safeDays * 24 * 60 * 60 * 1000);
    const res = await this.prisma.pushSubscription.deleteMany({
      where: {
        revokedAt: { not: null, lt: cutoff },
      },
    });
    return res.count;
  }

  /**
   * Despacha notificaciones Web Push para una notificación ya persistida (POST-COMMIT).
   * Garantías:
   * - Nunca propaga excepciones que afecten una entrada/salida autorizada.
   * - Revoca automáticamente suscripciones expiradas (HTTP 404 / 410 Gone).
   * - Reintenta una vez ante errores transitorios 5xx / red.
   * - Nunca registra endpoints completos ni claves p256dh/auth en logs.
   */
  async dispatchNotification(notification: NotificationDto): Promise<{
    attempted: number;
    delivered: number;
    revoked: number;
    failed: number;
  }> {
    if (!ELIGIBLE_PUSH_TYPES.has(notification.type)) {
      return { attempted: 0, delivered: 0, revoked: 0, failed: 0 };
    }

    if (!this.transport.isReady()) {
      return { attempted: 0, delivered: 0, revoked: 0, failed: 0 };
    }

    const subscriptions = await this.prisma.pushSubscription.findMany({
      where: {
        userId: notification.userId,
        residentialId: notification.residentialId,
        revokedAt: null,
      },
    });

    if (subscriptions.length === 0) {
      return { attempted: 0, delivered: 0, revoked: 0, failed: 0 };
    }

    const payload: WebPushPayload = {
      notificationId: notification.id,
      type: notification.type,
      title: notification.title,
      body: notification.message,
      tag: notification.id,
      url: notification.accessEventId ? '/my-access-history' : '/notifications',
      occurredAt: notification.createdAt,
    };
    const serialized = JSON.stringify(payload);

    let delivered = 0;
    let revoked = 0;
    let failed = 0;

    for (const sub of subscriptions) {
      const target: WebPushDeliveryTarget = {
        id: sub.id,
        endpoint: sub.endpoint,
        keys: { p256dh: sub.p256dh, auth: sub.auth },
      };

      const outcome = await this.deliverWithRetry(target, serialized);

      if (outcome === 'delivered') {
        delivered += 1;
        await this.prisma.pushSubscription
          .update({
            where: { id: sub.id },
            data: { lastUsedAt: new Date() },
          })
          .catch(() => undefined);
      } else if (outcome === 'expired') {
        revoked += 1;
        await this.prisma.pushSubscription
          .update({
            where: { id: sub.id },
            data: { revokedAt: new Date() },
          })
          .catch(() => undefined);
      } else {
        failed += 1;
      }
    }

    return {
      attempted: subscriptions.length,
      delivered,
      revoked,
      failed,
    };
  }

  private async deliverWithRetry(
    target: WebPushDeliveryTarget,
    serializedPayload: string,
  ): Promise<'delivered' | 'expired' | 'failed'> {
    const maxAttempts = 2;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        await this.transport.send(target, serializedPayload);
        return 'delivered';
      } catch (err: unknown) {
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode?: number }).statusCode)
            : undefined;

        if (statusCode === 404 || statusCode === 410) {
          this.logger.warn(
            `Push subscription ${target.id} expired (${statusCode}); revoking automatically`,
          );
          return 'expired';
        }

        const isTransient = !statusCode || statusCode >= 500 || statusCode === 429;
        if (attempt < maxAttempts && isTransient) {
          continue;
        }

        this.logger.warn(
          `Push delivery failed for subscription ${target.id} (status=${statusCode ?? 'network'})`,
        );
        return 'failed';
      }
    }
    return 'failed';
  }

  private configureVapid(): void {
    const publicKey = this.configService.get<string>('VAPID_PUBLIC_KEY')?.trim();
    const privateKey = this.configService.get<string>('VAPID_PRIVATE_KEY')?.trim();
    const subject =
      this.configService.get<string>('VAPID_SUBJECT')?.trim() || 'mailto:soporte@sac.local';

    if (publicKey && privateKey) {
      try {
        webpush.setVapidDetails(subject, publicKey, privateKey);
        this.vapidPublicKey = publicKey;
        this.vapidConfigured = true;
      } catch {
        this.logger.warn(
          'VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY inválidas; Web Push deshabilitado hasta configurar claves válidas',
        );
        this.vapidConfigured = false;
      }
    }
  }

  private createDefaultTransport(): PushDeliveryTransport {
    return {
      isReady: () => this.vapidConfigured,
      send: async (target, payload) => {
        const res = await webpush.sendNotification(
          {
            endpoint: target.endpoint,
            keys: target.keys,
          },
          payload,
          { TTL: 60 * 60 },
        );
        return { statusCode: res.statusCode };
      },
    };
  }

  private async assertActiveMembershipIfRequired(
    residentialId: string,
    actor: RequestUser,
  ): Promise<void> {
    if (actor.isPlatformAdmin) return;
    const member = await this.prisma.residentialMember.findUnique({
      where: { residentialId_userId: { residentialId, userId: actor.userId } },
      select: { status: true },
    });
    if (!member || member.status !== MembershipStatus.ACTIVE) {
      throw new ForbiddenException(
        'Requiere membresía activa en este residencial para gestionar notificaciones Push',
      );
    }
  }

  private mapSubscription(s: {
    id: string;
    userId: string;
    residentialId: string;
    endpoint: string;
    userAgent: string | null;
    lastUsedAt: Date | null;
    revokedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }): PushSubscriptionDto {
    return {
      id: s.id,
      userId: s.userId,
      residentialId: s.residentialId,
      endpointHost: extractSafeEndpointHost(s.endpoint),
      userAgent: s.userAgent,
      isActive: s.revokedAt === null,
      lastUsedAt: s.lastUsedAt ? s.lastUsedAt.toISOString() : null,
      revokedAt: s.revokedAt ? s.revokedAt.toISOString() : null,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    };
  }
}

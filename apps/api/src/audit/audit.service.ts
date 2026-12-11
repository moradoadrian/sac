import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service';

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'currentpassword',
  'newpassword',
  'token',
  'qrtoken',
  'rawtoken',
  'tokenhash',
  'invitationtoken',
  'refreshtoken',
  'accesstoken',
  'secret',
  'authorization',
  'cookie',
  'p256dh',
  'auth',
  'vapidprivatekey',
  'pushendpoint',
  'endpoint',
]);

export interface AuditEntryInput {
  residentialId?: string | null;
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
  userAgent?: string | null;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  sanitizeMetadata(data?: Record<string, unknown>): Record<string, unknown> | undefined {
    if (!data) return undefined;
    const sanitized: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data)) {
      if (SENSITIVE_KEYS.has(key.toLowerCase())) {
        sanitized[key] = '[REDACTED]';
      } else if (value && typeof value === 'object' && !Array.isArray(value)) {
        sanitized[key] = this.sanitizeMetadata(value as Record<string, unknown>);
      } else {
        sanitized[key] = value;
      }
    }
    return sanitized;
  }

  async log(entry: AuditEntryInput): Promise<void> {
    try {
      const metadata = this.sanitizeMetadata(entry.metadata);
      const residentialId = entry.residentialId ?? null;
      await this.prisma.runWithTenantContext(
        {
          residentialId,
          isPlatformAdmin: residentialId === null,
          actorUserId: entry.actorUserId ?? 'system',
          reason: residentialId === null ? `audit_global_${entry.action}` : undefined,
        },
        async (tx) =>
          tx.auditLog.create({
            data: {
              residentialId,
              actorUserId: entry.actorUserId ?? null,
              action: entry.action,
              entityType: entry.entityType,
              entityId: entry.entityId ?? null,
              metadata: (metadata as Prisma.InputJsonValue) ?? Prisma.JsonNull,
              ipAddress: entry.ipAddress ?? null,
              userAgent: entry.userAgent ? entry.userAgent.slice(0, 512) : null,
            },
          }),
      );
    } catch (error) {
      this.logger.error(
        `Failed to persist audit log for ${entry.action}: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }
}

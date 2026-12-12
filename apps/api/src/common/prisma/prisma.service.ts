import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_PG_IDENTIFIER_REGEX = /^[a-z_][a-z0-9_]{0,62}$/;

export const DEFAULT_RLS_RUNTIME_ROLE = 'sac_app_runtime';

export interface TenantTransactionContext {
  residentialId: string | null;
  isPlatformAdmin: boolean;
  /**
   * Identificador opcional del actor para trazabilidad cuando SUPERADMIN ejecuta
   * una excepción explícita multi-tenant (nunca se registran secretos ni PII).
   */
  actorUserId?: string;
  /** Motivo técnico/operativo obligatorio cuando `isPlatformAdmin` es true sin residentialId. */
  reason?: string;
  /** Permite desactivar explícitamente el cambio a `sac_app_runtime` solo si el entorno no lo soporta. */
  enforceRlsRole?: boolean;
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  private readonly rlsRuntimeRole: string;
  private readonly enforceRlsRoleByDefault: boolean;

  constructor() {
    super();
    const configuredRole = process.env.RLS_RUNTIME_ROLE?.trim() || DEFAULT_RLS_RUNTIME_ROLE;
    if (!SAFE_PG_IDENTIFIER_REGEX.test(configuredRole)) {
      throw new Error(`Invalid RLS_RUNTIME_ROLE identifier: ${configuredRole}`);
    }
    this.rlsRuntimeRole = configuredRole;
    this.enforceRlsRoleByDefault = process.env.RLS_ENFORCE_ROLE !== 'false';
  }

  async onModuleInit(): Promise<void> {
    if (process.env.NODE_ENV === 'test') {
      return;
    }
    await this.$connect();
    this.logger.log('Connected to PostgreSQL via Prisma');
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  getRlsRuntimeRole(): string {
    return this.rlsRuntimeRole;
  }

  /**
   * Ejecuta una transacción PostgreSQL con aislamiento RLS real en runtime:
   * 1. Cambia al rol sin `BYPASSRLS` (`SET LOCAL ROLE sac_app_runtime`).
   * 2. Fija `app.current_residential_id` y `app.is_platform_admin` con alcance estrictamente transaccional (`is_local = true`).
   * 3. Al hacer COMMIT o ROLLBACK, PostgreSQL revierte rol y GUCs automáticamente:
   *    cero fuga de contexto entre conexiones del pool (compatible con Neon PgBouncer).
   */
  async runWithTenantContext<T>(
    ctx: TenantTransactionContext,
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    const normalizedResidentialId = ctx.residentialId?.trim() || null;

    if (normalizedResidentialId && !UUID_REGEX.test(normalizedResidentialId)) {
      throw new BadRequestException('Identificador de residencial inválido para contexto RLS');
    }

    if (!ctx.isPlatformAdmin && !normalizedResidentialId) {
      throw new BadRequestException(
        'Contexto RLS inválido: un usuario sin privilegios de plataforma requiere residentialId',
      );
    }

    if (ctx.isPlatformAdmin && !normalizedResidentialId) {
      this.logger.log(
        JSON.stringify({
          event: 'rls_platform_admin_bypass',
          actorUserId: ctx.actorUserId ?? 'system',
          reason: ctx.reason ?? 'platform_admin_scoped_operation',
        }),
      );
    }

    const useRlsRole = ctx.enforceRlsRole ?? this.enforceRlsRoleByDefault;

    return this.$transaction(
      async (tx) => {
        if (useRlsRole) {
          // Identificador validado estrictamente en constructor con SAFE_PG_IDENTIFIER_REGEX
          await tx.$executeRawUnsafe(`SET LOCAL ROLE "${this.rlsRuntimeRole}"`);
        }
        await tx.$executeRaw`
          SELECT
            set_config('app.current_residential_id', ${normalizedResidentialId ?? ''}, true),
            set_config('app.is_platform_admin', ${ctx.isPlatformAdmin ? 'true' : 'false'}, true)
        `;
        return operation(tx);
      },
      { maxWait: 10_000, timeout: 15_000 },
    );
  }
}

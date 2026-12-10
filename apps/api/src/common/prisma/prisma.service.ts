import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';

export interface TenantTransactionContext {
  residentialId: string | null;
  isPlatformAdmin: boolean;
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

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

  /**
   * Ejecuta una transacción PostgreSQL fijando variables transaccionales (SET LOCAL)
   * compatibles con las políticas Row Level Security (RLS) definidas en prisma/rls-policies.sql.
   */
  async runWithTenantContext<T>(
    ctx: TenantTransactionContext,
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_residential_id', ${ctx.residentialId ?? ''}, true)`;
      await tx.$executeRaw`SELECT set_config('app.is_platform_admin', ${ctx.isPlatformAdmin ? 'true' : 'false'}, true)`;
      return operation(tx);
    });
  }
}

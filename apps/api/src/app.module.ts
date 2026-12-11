import { resolve } from 'node:path';
import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { validateEnv } from './config/env.schema';
import { PrismaModule } from './common/prisma/prisma.module';
import { PoliciesModule } from './common/policies/policies.module';
import { ApiMetricsService } from './common/observability/api-metrics.service';
import { CorrelationIdMiddleware } from './common/observability/correlation-id.middleware';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { CsrfGuard } from './common/guards/csrf.guard';
import { TenantContextGuard } from './common/guards/tenant-context.guard';
import { PermissionsGuard } from './common/guards/permissions.guard';
import { RolesModule } from './roles/roles.module';
import { MembershipsModule } from './memberships/memberships.module';
import { ResidentialsModule } from './residentials/residentials.module';
import { UsersModule } from './users/users.module';
import { PropertiesModule } from './properties/properties.module';
import { ResidentsModule } from './residents/residents.module';
import { AuthorizedContactsModule } from './authorized-contacts/authorized-contacts.module';
import { VehiclesModule } from './vehicles/vehicles.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { VisitorsModule } from './visitors/visitors.module';
import { InvitationsModule } from './invitations/invitations.module';
import { AccessControlModule } from './access-control/access-control.module';
import { RealtimeModule } from './realtime/realtime.module';
import { NotificationsModule } from './notifications/notifications.module';
import { HealthController } from './health.controller';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [resolve(process.cwd(), '.env'), resolve(__dirname, '..', '.env')],
      validate: validateEnv,
    }),
    ThrottlerModule.forRoot([
      {
        ttl: 60_000,
        limit: 120,
      },
    ]),
    PrismaModule,
    PoliciesModule,
    AuditModule,
    AuthModule,
    RolesModule,
    MembershipsModule,
    ResidentialsModule,
    UsersModule,
    PropertiesModule,
    ResidentsModule,
    AuthorizedContactsModule,
    VehiclesModule,
    DashboardModule,
    VisitorsModule,
    InvitationsModule,
    RealtimeModule,
    NotificationsModule,
    AccessControlModule,
  ],
  controllers: [HealthController],
  providers: [
    ApiMetricsService,
    CorrelationIdMiddleware,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: TenantContextGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationIdMiddleware).forRoutes('*');
  }
}

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import {
  AuthenticatedUser,
  MembershipStatus,
  PermissionCode,
  RoleCode,
  UserMembershipSummary,
} from '@sac/shared-types';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { SessionRevocationService } from '../common/policies/session-revocation.service';
import { PasswordService } from './password.service';
import { EmailService } from './email.service';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  SwitchResidentialDto,
  UpdateProfileDto,
} from './dto/auth.dto';
import { RequestUser } from '../common/interfaces/request-user.interface';
import { AccessTokenPayload } from './jwt-auth.guard';

// Clave fija para pg_advisory_xact_lock en el bootstrap del primer SUPERADMIN
const BOOTSTRAP_ADVISORY_LOCK_KEY = 73210001;

export interface SessionTokens {
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
  refreshExpiresAt: Date;
}

export interface RequestMeta {
  ipAddress?: string;
  userAgent?: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly passwordService: PasswordService,
    private readonly emailService: EmailService,
    private readonly auditService: AuditService,
    @Optional() private readonly sessionRevocation?: SessionRevocationService,
  ) {}

  async getBootstrapStatus(): Promise<{ requiresBootstrap: boolean }> {
    const totalUsers = await this.prisma.user.count();
    return { requiresBootstrap: totalUsers === 0 };
  }

  /**
   * Bootstrap seguro del primer SUPERADMIN:
   * - Solo se permite cuando no existe ningún usuario ni platform_admin en la base de datos.
   * - Serializa ejecuciones concurrentes mediante `pg_advisory_xact_lock` dentro de la transacción PostgreSQL,
   *   garantizando que solo una solicitud concurrente pueda inicializar la plataforma.
   */
  async bootstrapSuperadmin(
    dto: RegisterDto,
    meta: RequestMeta,
  ): Promise<{ id: string; email: string; isPlatformAdmin: boolean }> {
    const email = dto.email.trim().toLowerCase();
    const passwordHash = await this.passwordService.hash(dto.password);

    const created = await this.prisma.$transaction(async (tx) => {
      if (typeof tx.$executeRaw === 'function') {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${BOOTSTRAP_ADVISORY_LOCK_KEY})`;
      }

      const [totalUsers, totalAdmins] = await Promise.all([
        tx.user.count(),
        tx.platformAdmin.count(),
      ]);

      if (totalUsers > 0 || totalAdmins > 0) {
        throw new ForbiddenException(
          'La plataforma ya fue inicializada; el bootstrap del primer SUPERADMIN está deshabilitado.',
        );
      }

      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          firstName: dto.firstName.trim(),
          lastName: dto.lastName.trim(),
          phone: dto.phone?.trim() || null,
          isActive: true,
        },
      });

      await tx.platformAdmin.create({
        data: {
          userId: user.id,
          isActive: true,
          notes: 'Initial SUPERADMIN created via concurrency-safe bootstrap',
        },
      });

      return user;
    });

    await this.auditService.log({
      residentialId: null,
      actorUserId: created.id,
      action: 'AUTH_BOOTSTRAP_SUPERADMIN',
      entityType: 'User',
      entityId: created.id,
      metadata: { isBootstrap: true },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      id: created.id,
      email: created.email,
      isPlatformAdmin: true,
    };
  }

  async login(
    dto: LoginDto,
    meta: RequestMeta,
  ): Promise<{ user: AuthenticatedUser; tokens: SessionTokens }> {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: {
        platformAdmin: true,
        memberships: {
          where: { status: MembershipStatus.ACTIVE, residential: { isActive: true } },
          include: { residential: true },
          orderBy: { residential: { name: 'asc' } },
        },
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Credenciales inválidas');
    }

    const validPassword = await this.passwordService.verify(user.passwordHash, dto.password);
    if (!validPassword) {
      await this.auditService.log({
        actorUserId: user.id,
        action: 'AUTH_LOGIN_FAILED',
        entityType: 'User',
        entityId: user.id,
        metadata: { reason: 'invalid_password' },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new UnauthorizedException('Credenciales inválidas');
    }

    const isPlatformAdmin = Boolean(user.platformAdmin?.isActive);
    const activeResidentialId = await this.resolveInitialResidentialId(
      isPlatformAdmin,
      user.memberships.map((m) => m.residentialId),
      dto.residentialId,
    );

    const tokens = await this.createRefreshSession(user.id, activeResidentialId, meta);

    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    await this.auditService.log({
      residentialId: activeResidentialId,
      actorUserId: user.id,
      action: 'AUTH_LOGIN_SUCCESS',
      entityType: 'User',
      entityId: user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    const authenticatedUser = await this.buildAuthenticatedUser(user.id, activeResidentialId);
    return { user: authenticatedUser, tokens };
  }

  /**
   * Registro controlado:
   * - Cuando no existe ningún usuario en la base de datos, delega al bootstrap seguro concurrente.
   * - Una vez inicializada la plataforma, el registro público queda permanentemente deshabilitado
   *   (los administradores crean usuarios mediante POST /api/v1/users).
   */
  async registerControlled(
    dto: RegisterDto,
    actor: RequestUser | undefined,
    meta: RequestMeta,
  ): Promise<{ id: string; email: string; isPlatformAdmin: boolean }> {
    const totalUsers = await this.prisma.user.count();
    if (totalUsers === 0) {
      return this.bootstrapSuperadmin(dto, meta);
    }

    if (
      !actor ||
      (!actor.isPlatformAdmin && !actor.activePermissions.includes(PermissionCode.USERS_CREATE))
    ) {
      throw new ForbiddenException(
        'El registro público está deshabilitado. Un administrador debe crear la cuenta.',
      );
    }

    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('Ya existe un usuario registrado con ese correo');
    }

    const passwordHash = await this.passwordService.hash(dto.password);
    const created = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        firstName: dto.firstName.trim(),
        lastName: dto.lastName.trim(),
        phone: dto.phone?.trim() || null,
        isActive: true,
      },
    });

    await this.auditService.log({
      residentialId: actor.activeResidentialId ?? null,
      actorUserId: actor.userId,
      action: 'USER_REGISTERED',
      entityType: 'User',
      entityId: created.id,
      metadata: { isBootstrap: false },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      id: created.id,
      email: created.email,
      isPlatformAdmin: false,
    };
  }

  async refreshSession(
    rawRefreshToken: string | undefined,
    meta: RequestMeta,
  ): Promise<{ user: AuthenticatedUser; tokens: SessionTokens }> {
    if (!rawRefreshToken) {
      throw new UnauthorizedException('Token de renovación ausente');
    }

    const tokenHash = this.passwordService.hashToken(rawRefreshToken);
    const session = await this.prisma.refreshSession.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            platformAdmin: true,
            memberships: {
              where: { status: MembershipStatus.ACTIVE, residential: { isActive: true } },
            },
          },
        },
      },
    });

    if (!session) {
      throw new UnauthorizedException('Sesión inválida');
    }

    // Detección de reutilización de refresh token revocado -> revoca todas las sesiones del usuario
    if (session.revokedAt) {
      await this.prisma.refreshSession.updateMany({
        where: { userId: session.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.auditService.log({
        actorUserId: session.userId,
        action: 'AUTH_REFRESH_REUSE_DETECTED',
        entityType: 'RefreshSession',
        entityId: session.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new UnauthorizedException('Sesión comprometida; inicie sesión nuevamente');
    }

    if (session.expiresAt <= new Date() || !session.user.isActive) {
      await this.prisma.refreshSession.update({
        where: { id: session.id },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('Sesión expirada o usuario inactivo');
    }

    // Rotación atómica: marca la sesión anterior como revocada evitando doble uso concurrente
    const claimed = await this.prisma.refreshSession.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (claimed.count === 0) {
      await this.prisma.refreshSession.updateMany({
        where: { userId: session.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('Sesión comprometida; inicie sesión nuevamente');
    }

    const isPlatformAdmin = Boolean(session.user.platformAdmin?.isActive);
    const activeResidentialId = await this.resolveInitialResidentialId(
      isPlatformAdmin,
      session.user.memberships.map((m) => m.residentialId),
      session.activeResidentialId ?? undefined,
    );

    const tokens = await this.createRefreshSession(session.userId, activeResidentialId, meta);
    const user = await this.buildAuthenticatedUser(session.userId, activeResidentialId);
    return { user, tokens };
  }

  async logout(
    sessionId: string | undefined,
    rawRefreshToken: string | undefined,
    actorUserId: string | undefined,
    meta: RequestMeta,
  ): Promise<void> {
    if (sessionId) {
      await this.prisma.refreshSession.updateMany({
        where: { id: sessionId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      this.sessionRevocation?.notifySessionRevoked(sessionId);
    } else if (rawRefreshToken) {
      const tokenHash = this.passwordService.hashToken(rawRefreshToken);
      const found = await this.prisma.refreshSession.findUnique({
        where: { tokenHash },
        select: { id: true },
      });
      await this.prisma.refreshSession.updateMany({
        where: { tokenHash, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (found) {
        this.sessionRevocation?.notifySessionRevoked(found.id);
      }
    }

    if (actorUserId) {
      await this.auditService.log({
        actorUserId,
        action: 'AUTH_LOGOUT',
        entityType: 'RefreshSession',
        entityId: sessionId ?? null,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    }
  }

  async logoutAllSessions(actor: RequestUser, meta: RequestMeta): Promise<{ revokedCount: number }> {
    const res = await this.prisma.refreshSession.updateMany({
      where: { userId: actor.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.sessionRevocation?.notifyUserSessionsRevoked(actor.userId);

    await this.auditService.log({
      residentialId: actor.activeResidentialId,
      actorUserId: actor.userId,
      action: 'AUTH_LOGOUT_ALL_SESSIONS',
      entityType: 'User',
      entityId: actor.userId,
      metadata: { revokedCount: res.count },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { revokedCount: res.count };
  }

  async listActiveSessions(actor: RequestUser) {
    const sessions = await this.prisma.refreshSession.findMany({
      where: {
        userId: actor.userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: {
        id: true,
        activeResidentialId: true,
        ipAddress: true,
        userAgent: true,
        createdAt: true,
        expiresAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    return sessions.map((s) => ({
      ...s,
      isCurrent: s.id === actor.sessionId,
      createdAt: s.createdAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
    }));
  }

  async switchResidential(
    actor: RequestUser,
    dto: SwitchResidentialDto,
    meta: RequestMeta,
  ): Promise<{ user: AuthenticatedUser; accessToken: string; csrfToken: string }> {
    const residential = await this.prisma.residential.findFirst({
      where: { id: dto.residentialId, isActive: true },
    });
    if (!residential) {
      throw new ForbiddenException('Residencial no disponible o inactivo');
    }

    if (!actor.isPlatformAdmin) {
      const membership = await this.prisma.residentialMember.findFirst({
        where: {
          residentialId: dto.residentialId,
          userId: actor.userId,
          status: MembershipStatus.ACTIVE,
        },
      });
      if (!membership) {
        throw new ForbiddenException('No pertenece al residencial solicitado');
      }
    }

    await this.prisma.refreshSession.update({
      where: { id: actor.sessionId },
      data: { activeResidentialId: dto.residentialId },
    });
    // Revocar suscripciones WebSocket ligadas al residencial anterior para forzar reconexión limpia
    this.sessionRevocation?.notifySessionRevoked(actor.sessionId);

    const accessToken = await this.signAccessToken({
      sub: actor.userId,
      sid: actor.sessionId,
      rid: dto.residentialId,
    });
    const csrfToken = this.passwordService.generateOpaqueToken(24);

    await this.auditService.log({
      residentialId: dto.residentialId,
      actorUserId: actor.userId,
      action: 'AUTH_SWITCH_RESIDENTIAL',
      entityType: 'Residential',
      entityId: dto.residentialId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    const user = await this.buildAuthenticatedUser(actor.userId, dto.residentialId);
    return { user, accessToken, csrfToken };
  }

  async getMe(actor: RequestUser): Promise<AuthenticatedUser> {
    return this.buildAuthenticatedUser(actor.userId, actor.activeResidentialId);
  }

  async forgotPassword(dto: ForgotPasswordDto, meta: RequestMeta): Promise<{ message: string }> {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });

    if (user && user.isActive) {
      const rawToken = this.passwordService.generateOpaqueToken(32);
      const tokenHash = this.passwordService.hashToken(rawToken);
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 30 * 60 * 1000);

      await this.prisma.$transaction([
        // Invalida tokens previos no utilizados para que solo el más reciente sea válido
        this.prisma.passwordResetToken.updateMany({
          where: { userId: user.id, usedAt: null },
          data: { usedAt: now },
        }),
        this.prisma.passwordResetToken.create({
          data: {
            userId: user.id,
            tokenHash,
            expiresAt,
          },
        }),
      ]);

      const primaryOrigin =
        this.configService
          .get<string>('APP_URL', 'http://localhost:5173')
          .split(',')[0]
          ?.trim()
          .replace(/\/+$/, '') || 'http://localhost:5173';
      await this.emailService.sendPasswordResetEmail({
        to: user.email,
        recipientName: `${user.firstName} ${user.lastName}`,
        resetUrl: `${primaryOrigin}/reset-password?token=${rawToken}`,
        expiresInMinutes: 30,
      });

      await this.auditService.log({
        actorUserId: user.id,
        action: 'AUTH_PASSWORD_RESET_REQUESTED',
        entityType: 'User',
        entityId: user.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    }

    // Respuesta neutra para evitar enumeración de correos
    return {
      message:
        'Si el correo existe en SAC, se han enviado instrucciones para restablecer la contraseña.',
    };
  }

  async resetPassword(dto: ResetPasswordDto, meta: RequestMeta): Promise<{ message: string }> {
    const tokenHash = this.passwordService.hashToken(dto.token);
    const resetRecord = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    const now = new Date();
    if (
      !resetRecord ||
      resetRecord.usedAt ||
      resetRecord.expiresAt <= now ||
      !resetRecord.user.isActive
    ) {
      throw new BadRequestException('El enlace de recuperación es inválido o ha expirado');
    }

    const passwordHash = await this.passwordService.hash(dto.newPassword);

    await this.prisma.$transaction(async (tx) => {
      // Consumo atómico de un solo uso para evitar condiciones de carrera
      const claimed = await tx.passwordResetToken.updateMany({
        where: { id: resetRecord.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) {
        throw new BadRequestException('El enlace de recuperación ya fue utilizado o expiró');
      }

      await tx.user.update({
        where: { id: resetRecord.userId },
        data: { passwordHash },
      });

      await tx.refreshSession.updateMany({
        where: { userId: resetRecord.userId, revokedAt: null },
        data: { revokedAt: now },
      });
    });

    await this.auditService.log({
      actorUserId: resetRecord.userId,
      action: 'AUTH_PASSWORD_RESET_COMPLETED',
      entityType: 'User',
      entityId: resetRecord.userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { message: 'Contraseña actualizada correctamente. Inicie sesión con su nueva clave.' };
  }

  async updateProfile(
    actor: RequestUser,
    dto: UpdateProfileDto,
    meta: RequestMeta,
  ): Promise<AuthenticatedUser> {
    await this.prisma.user.update({
      where: { id: actor.userId },
      data: {
        firstName: dto.firstName?.trim(),
        lastName: dto.lastName?.trim(),
        phone: dto.phone !== undefined ? dto.phone.trim() || null : undefined,
      },
    });

    await this.auditService.log({
      residentialId: actor.activeResidentialId,
      actorUserId: actor.userId,
      action: 'USER_PROFILE_UPDATED',
      entityType: 'User',
      entityId: actor.userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return this.buildAuthenticatedUser(actor.userId, actor.activeResidentialId);
  }

  async changePassword(
    actor: RequestUser,
    dto: ChangePasswordDto,
    meta: RequestMeta,
  ): Promise<{ message: string }> {
    const user = await this.prisma.user.findUnique({ where: { id: actor.userId } });
    if (!user) {
      throw new UnauthorizedException('Usuario no encontrado');
    }

    const valid = await this.passwordService.verify(user.passwordHash, dto.currentPassword);
    if (!valid) {
      throw new BadRequestException('La contraseña actual es incorrecta');
    }

    if (dto.newPassword === dto.currentPassword) {
      throw new BadRequestException('La nueva contraseña debe ser diferente a la contraseña actual');
    }

    const passwordHash = await this.passwordService.hash(dto.newPassword);
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: actor.userId },
        data: { passwordHash },
      }),
      this.prisma.refreshSession.updateMany({
        where: {
          userId: actor.userId,
          id: { not: actor.sessionId },
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      }),
    ]);

    await this.auditService.log({
      residentialId: actor.activeResidentialId,
      actorUserId: actor.userId,
      action: 'AUTH_PASSWORD_CHANGED',
      entityType: 'User',
      entityId: actor.userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { message: 'Contraseña actualizada exitosamente' };
  }

  async buildAuthenticatedUser(
    userId: string,
    activeResidentialId: string | null,
  ): Promise<AuthenticatedUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        platformAdmin: true,
        memberships: {
          where: { status: MembershipStatus.ACTIVE, residential: { isActive: true } },
          include: {
            residential: true,
            memberRoles: {
              include: {
                role: {
                  include: {
                    rolePermissions: { include: { permission: true } },
                  },
                },
              },
            },
          },
          orderBy: { residential: { name: 'asc' } },
        },
      },
    });

    if (!user) {
      throw new UnauthorizedException('Usuario no encontrado');
    }

    const isPlatformAdmin = Boolean(user.platformAdmin?.isActive);

    const memberships: UserMembershipSummary[] = user.memberships.map((m) => {
      const roles = Array.from(new Set(m.memberRoles.map((mr) => mr.role.code as RoleCode)));
      const permissions = Array.from(
        new Set(
          m.memberRoles.flatMap((mr) =>
            mr.role.rolePermissions.map((rp) => rp.permission.code as PermissionCode),
          ),
        ),
      );
      return {
        membershipId: m.id,
        residentialId: m.residentialId,
        residentialName: m.residential.name,
        residentialSlug: m.residential.slug,
        residentialIsActive: m.residential.isActive,
        status: m.status as MembershipStatus,
        roles,
        permissions,
      };
    });

    const activeMembership = memberships.find((m) => m.residentialId === activeResidentialId);
    const activeRoles = new Set<RoleCode>(activeMembership?.roles ?? []);
    const activePermissions = new Set<PermissionCode>(activeMembership?.permissions ?? []);

    if (isPlatformAdmin) {
      activeRoles.add(RoleCode.SUPERADMIN);
      Object.values(PermissionCode).forEach((p) => activePermissions.add(p));
    }

    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone,
      isActive: user.isActive,
      isPlatformAdmin,
      activeResidentialId,
      memberships,
      activeRoles: Array.from(activeRoles),
      activePermissions: Array.from(activePermissions),
      createdAt: user.createdAt.toISOString(),
    };
  }

  private async resolveInitialResidentialId(
    isPlatformAdmin: boolean,
    membershipResidentialIds: string[],
    preferredId?: string,
  ): Promise<string | null> {
    if (preferredId) {
      if (isPlatformAdmin) {
        const res = await this.prisma.residential.findFirst({
          where: { id: preferredId, isActive: true },
          select: { id: true },
        });
        if (res) return res.id;
      } else if (membershipResidentialIds.includes(preferredId)) {
        return preferredId;
      }
    }
    return membershipResidentialIds[0] ?? null;
  }

  private async createRefreshSession(
    userId: string,
    activeResidentialId: string | null,
    meta: RequestMeta,
  ): Promise<SessionTokens> {
    const rawRefreshToken = this.passwordService.generateOpaqueToken(48);
    const tokenHash = this.passwordService.hashToken(rawRefreshToken);
    const refreshMs = this.parseDurationMs(
      this.configService.get<string>('JWT_REFRESH_EXPIRES_IN', '7d'),
      7 * 24 * 60 * 60 * 1000,
    );
    const refreshExpiresAt = new Date(Date.now() + refreshMs);

    const session = await this.prisma.refreshSession.create({
      data: {
        userId,
        activeResidentialId,
        tokenHash,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ? meta.userAgent.slice(0, 512) : null,
        expiresAt: refreshExpiresAt,
      },
    });

    const accessToken = await this.signAccessToken({
      sub: userId,
      sid: session.id,
      rid: activeResidentialId,
    });
    const csrfToken = this.passwordService.generateOpaqueToken(24);

    return { accessToken, refreshToken: rawRefreshToken, csrfToken, refreshExpiresAt };
  }

  private async signAccessToken(payload: AccessTokenPayload): Promise<string> {
    const expiresIn = this.configService.get<string>('JWT_ACCESS_EXPIRES_IN', '15m');
    return this.jwtService.signAsync(payload, {
      secret: this.configService.get<string>('JWT_SECRET'),
      expiresIn: expiresIn as never,
    });
  }

  private parseDurationMs(input: string, fallbackMs: number): number {
    const match = /^(\d+)([smhd])$/i.exec(input.trim());
    if (!match) return fallbackMs;
    const value = Number(match[1]);
    const unit = match[2].toLowerCase();
    const mult =
      unit === 's' ? 1000 : unit === 'm' ? 60_000 : unit === 'h' ? 3_600_000 : 86_400_000;
    return value * mult;
  }
}

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { MembershipStatus, RoleCode } from '@sac/shared-types';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PasswordService } from '../auth/password.service';
import { MembershipsService } from '../memberships/memberships.service';
import { TenantPolicyService } from '../common/policies/tenant-policy.service';
import { RequestUser } from '../common/interfaces/request-user.interface';
import {
  AssignUserMembershipDto,
  CreateUserDto,
  QueryUsersDto,
  UpdateUserDto,
} from './dto/users.dto';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwordService: PasswordService,
    private readonly membershipsService: MembershipsService,
    private readonly auditService: AuditService,
    private readonly tenantPolicy: TenantPolicyService,
  ) {}

  async create(dto: CreateUserDto, actor: RequestUser) {
    const email = dto.email.trim().toLowerCase();

    // Resolver residencial destino de forma segura: nunca confiar en el frontend para no-SUPERADMIN
    let targetResidentialId: string | null = null;
    if (actor.isPlatformAdmin) {
      targetResidentialId = dto.residentialId ?? actor.activeResidentialId ?? null;
    } else {
      if (!actor.activeResidentialId) {
        throw new BadRequestException('Debe tener un residencial activo para crear usuarios');
      }
      if (dto.residentialId && dto.residentialId !== actor.activeResidentialId) {
        throw new ForbiddenException('No puede crear usuarios para otro residencial');
      }
      targetResidentialId = actor.activeResidentialId;
    }

    const roles = dto.roles && dto.roles.length > 0 ? dto.roles : targetResidentialId ? [RoleCode.RESIDENT] : [];
    if (roles.includes(RoleCode.SUPERADMIN)) {
      throw new ForbiddenException('No se puede asignar SUPERADMIN como rol de residencial');
    }

    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('Ya existe un usuario con ese correo electrónico');
    }

    const passwordHash = await this.passwordService.hash(dto.password);

    const createdUser = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        firstName: dto.firstName.trim(),
        lastName: dto.lastName.trim(),
        phone: dto.phone?.trim() || null,
        isActive: true,
      },
    });

    if (targetResidentialId && roles.length > 0) {
      await this.membershipsService.upsertMembership(
        {
          userId: createdUser.id,
          residentialId: targetResidentialId,
          roles,
          status: MembershipStatus.ACTIVE,
        },
        actor,
      );
    }

    await this.auditService.log({
      residentialId: targetResidentialId,
      actorUserId: actor.userId,
      action: 'USER_CREATED',
      entityType: 'User',
      entityId: createdUser.id,
      metadata: { roles, residentialId: targetResidentialId },
    });

    return this.findOne(createdUser.id, actor);
  }

  async findAll(query: QueryUsersDto, actor: RequestUser) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.UserWhereInput = {};

    // Aislamiento multi-tenant estricto:
    // Un ADMIN de residencial SOLO ve usuarios miembros de su residencial activo.
    // Un SUPERADMIN con residencial activo seleccionado filtra por ese residencial,
    // o ve todos los usuarios si está en vista global.
    if (!actor.isPlatformAdmin) {
      if (!actor.activeResidentialId) {
        throw new BadRequestException('Debe seleccionar un residencial activo');
      }
      where.memberships = {
        some: {
          residentialId: actor.activeResidentialId,
          ...(query.role ? { memberRoles: { some: { role: { code: query.role } } } } : {}),
        },
      };
    } else if (actor.activeResidentialId) {
      where.memberships = {
        some: {
          residentialId: actor.activeResidentialId,
          ...(query.role ? { memberRoles: { some: { role: { code: query.role } } } } : {}),
        },
      };
    } else if (query.role) {
      if (query.role === RoleCode.SUPERADMIN) {
        where.platformAdmin = { isActive: true };
      } else {
        where.memberships = {
          some: { memberRoles: { some: { role: { code: query.role } } } },
        };
      }
    }

    if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    }

    if (query.search?.trim()) {
      const term = query.search.trim();
      where.OR = [
        { email: { contains: term, mode: 'insensitive' } },
        { firstName: { contains: term, mode: 'insensitive' } },
        { lastName: { contains: term, mode: 'insensitive' } },
      ];
    }

    const membershipWhere: Prisma.ResidentialMemberWhereInput = actor.isPlatformAdmin
      ? {}
      : { residentialId: actor.activeResidentialId ?? undefined };

    const isPlatformScope = actor.isPlatformAdmin && !actor.activeResidentialId;

    const [users, total] = await this.prisma.runWithTenantContext(
      {
        residentialId: isPlatformScope ? null : actor.activeResidentialId!,
        isPlatformAdmin: isPlatformScope,
        actorUserId: actor.userId,
        reason: isPlatformScope ? 'users_list_platform_scope' : undefined,
      },
      async (tx) =>
        Promise.all([
          tx.user.findMany({
            where,
            include: {
              platformAdmin: true,
              memberships: {
                where: membershipWhere,
                include: {
                  residential: { select: { id: true, name: true } },
                  memberRoles: { include: { role: true } },
                },
              },
            },
            orderBy: { createdAt: 'desc' },
            skip,
            take: limit,
          }),
          tx.user.count({ where }),
        ]),
    );

    return {
      items: users.map((u) => this.mapUserSummary(u)),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async findOne(id: string, actor: RequestUser) {
    if (!actor.isPlatformAdmin && !actor.activeResidentialId) {
      throw new BadRequestException('Debe seleccionar un residencial activo');
    }

    const isPlatformScope = actor.isPlatformAdmin && !actor.activeResidentialId;
    const user = await this.prisma.runWithTenantContext(
      {
        residentialId: isPlatformScope ? null : actor.activeResidentialId!,
        isPlatformAdmin: isPlatformScope,
        actorUserId: actor.userId,
        reason: isPlatformScope ? 'users_find_one_platform_scope' : undefined,
      },
      async (tx) =>
        tx.user.findUnique({
          where: { id },
          include: {
            platformAdmin: true,
            memberships: {
              where: actor.isPlatformAdmin ? {} : { residentialId: actor.activeResidentialId! },
              include: {
                residential: { select: { id: true, name: true } },
                memberRoles: { include: { role: true } },
              },
            },
          },
        }),
    );

    if (!user) {
      throw new NotFoundException('Usuario no encontrado');
    }

    if (!actor.isPlatformAdmin) {
      const belongsToTenant = user.memberships.some(
        (m) => m.residentialId === actor.activeResidentialId,
      );
      if (!belongsToTenant) {
        throw new ForbiddenException('No tiene acceso a usuarios fuera de su residencial');
      }
    }

    return this.mapUserSummary(user);
  }

  async update(id: string, dto: UpdateUserDto, actor: RequestUser) {
    await this.findOne(id, actor);

    await this.prisma.user.update({
      where: { id },
      data: {
        firstName: dto.firstName?.trim(),
        lastName: dto.lastName?.trim(),
        phone: dto.phone !== undefined ? dto.phone.trim() || null : undefined,
      },
    });

    await this.auditService.log({
      residentialId: actor.activeResidentialId,
      actorUserId: actor.userId,
      action: 'USER_UPDATED',
      entityType: 'User',
      entityId: id,
      metadata: { updatedFields: Object.keys(dto) },
    });

    return this.findOne(id, actor);
  }

  async toggleStatus(id: string, isActive: boolean, actor: RequestUser) {
    await this.findOne(id, actor);

    // Excepción controlada y auditada: necesitamos verificar si el usuario pertenece
    // a otros residenciales antes de permitir un cambio de estado global, sin exponer
    // nunca los datos de esos otros residenciales al actor.
    const targetWithAllMemberships = await this.prisma.runWithTenantContext(
      {
        residentialId: null,
        isPlatformAdmin: true,
        actorUserId: actor.userId,
        reason: 'check_cross_tenant_user_memberships_before_global_toggle',
      },
      async (tx) =>
        tx.user.findUnique({
          where: { id },
          include: {
            platformAdmin: true,
            memberships: { select: { residentialId: true } },
          },
        }),
    );
    if (!targetWithAllMemberships) {
      throw new NotFoundException('Usuario no encontrado');
    }

    this.tenantPolicy.assertCanToggleGlobalUserStatus(
      actor,
      id,
      targetWithAllMemberships.memberships.map((m) => m.residentialId),
      Boolean(targetWithAllMemberships.platformAdmin?.isActive),
    );

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: { isActive },
      });

      if (!isActive) {
        await tx.refreshSession.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
    });

    await this.auditService.log({
      residentialId: actor.activeResidentialId,
      actorUserId: actor.userId,
      action: isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
      entityType: 'User',
      entityId: id,
      metadata: { isActive },
    });

    return this.findOne(id, actor);
  }

  async assignMembership(id: string, dto: AssignUserMembershipDto, actor: RequestUser) {
    const residentialId = actor.isPlatformAdmin
      ? dto.residentialId ?? actor.activeResidentialId
      : actor.activeResidentialId;

    if (!residentialId) {
      throw new BadRequestException('Debe especificar un residencial válido');
    }

    if (!actor.isPlatformAdmin && dto.residentialId && dto.residentialId !== actor.activeResidentialId) {
      throw new ForbiddenException('No puede asignar membresías en otro residencial');
    }

    await this.membershipsService.upsertMembership(
      {
        userId: id,
        residentialId,
        roles: dto.roles,
        status: dto.status ?? MembershipStatus.ACTIVE,
      },
      actor,
    );

    return this.findOne(id, actor);
  }

  private mapUserSummary(user: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    phone: string | null;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
    platformAdmin: { isActive: boolean } | null;
    memberships: Array<{
      id: string;
      residentialId: string;
      status: string;
      residential: { id: string; name: string };
      memberRoles: Array<{ role: { code: string } }>;
    }>;
  }) {
    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone,
      isActive: user.isActive,
      isPlatformAdmin: Boolean(user.platformAdmin?.isActive),
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
      memberships: user.memberships.map((m) => ({
        id: m.id,
        residentialId: m.residentialId,
        residentialName: m.residential.name,
        status: m.status as MembershipStatus,
        roles: m.memberRoles.map((mr) => mr.role.code as RoleCode),
      })),
    };
  }
}

import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { MembershipStatus, RoleCode } from '@sac/shared-types';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { TenantPolicyService } from '../common/policies/tenant-policy.service';
import { RequestUser } from '../common/interfaces/request-user.interface';
import {
  CreateMembershipDto,
  QueryMembershipsDto,
  UpdateMembershipDto,
} from './dto/memberships.dto';

export interface UpsertMembershipInput {
  userId: string;
  residentialId: string;
  roles: RoleCode[];
  status?: MembershipStatus;
}

@Injectable()
export class MembershipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly tenantPolicy: TenantPolicyService,
  ) {}

  async findAll(query: QueryMembershipsDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.ResidentialMemberWhereInput = { residentialId };
    if (query.status) where.status = query.status;
    if (query.role) {
      where.memberRoles = { some: { role: { code: query.role } } };
    }
    if (query.search?.trim()) {
      const term = query.search.trim();
      where.user = {
        OR: [
          { email: { contains: term, mode: 'insensitive' } },
          { firstName: { contains: term, mode: 'insensitive' } },
          { lastName: { contains: term, mode: 'insensitive' } },
        ],
      };
    }

    const [items, total] = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) =>
        Promise.all([
          tx.residentialMember.findMany({
            where,
            include: {
              residential: { select: { id: true, name: true, slug: true } },
              user: {
                select: {
                  id: true,
                  email: true,
                  firstName: true,
                  lastName: true,
                  phone: true,
                  isActive: true,
                },
              },
              memberRoles: { include: { role: true } },
            },
            orderBy: { createdAt: 'desc' },
            skip,
            take: limit,
          }),
          tx.residentialMember.count({ where }),
        ]),
    );

    return {
      items: items.map((m) => this.mapMembership(m)),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async createByDto(dto: CreateMembershipDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor, dto.residentialId);
    let userId = dto.userId;

    if (!userId && dto.email) {
      const user = await this.prisma.user.findUnique({
        where: { email: dto.email.trim().toLowerCase() },
        select: { id: true },
      });
      if (!user) {
        throw new NotFoundException('No existe un usuario registrado con ese correo');
      }
      userId = user.id;
    }

    if (!userId) {
      throw new BadRequestException('Debe especificar userId o email del usuario');
    }

    return this.upsertMembership(
      {
        userId,
        residentialId,
        roles: dto.roles,
        status: dto.status ?? MembershipStatus.ACTIVE,
      },
      actor,
    );
  }

  async upsertMembership(input: UpsertMembershipInput, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(
      actor,
      input.residentialId,
    );
    this.tenantPolicy.assertAssignableTenantRoles(input.roles);

    const uniqueRoles = Array.from(new Set(input.roles));
    const nextStatus = input.status ?? MembershipStatus.ACTIVE;

    const membership = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const [user, residential, roleEntities] = await Promise.all([
          tx.user.findUnique({ where: { id: input.userId } }),
          tx.residential.findUnique({ where: { id: residentialId } }),
          tx.role.findMany({
            where: { code: { in: uniqueRoles }, isSystem: true },
          }),
        ]);

        if (!user) throw new NotFoundException('Usuario no encontrado');
        if (!residential) throw new NotFoundException('Residencial no encontrado');
        if (roleEntities.length !== uniqueRoles.length) {
          throw new BadRequestException('Uno o más roles especificados no existen');
        }

        const member = await tx.residentialMember.upsert({
          where: {
            residentialId_userId: {
              residentialId,
              userId: input.userId,
            },
          },
          update: {
            status: nextStatus,
          },
          create: {
            residentialId,
            userId: input.userId,
            status: nextStatus,
          },
        });

        await tx.memberRole.deleteMany({
          where: { memberId: member.id, residentialId },
        });

        await tx.memberRole.createMany({
          data: roleEntities.map((role) => ({
            residentialId,
            memberId: member.id,
            roleId: role.id,
          })),
        });

        if (nextStatus !== MembershipStatus.ACTIVE) {
          await tx.refreshSession.updateMany({
            where: {
              userId: input.userId,
              activeResidentialId: residentialId,
              revokedAt: null,
            },
            data: { activeResidentialId: null },
          });
        }

        return tx.residentialMember.findUnique({
          where: { id: member.id },
          include: {
            residential: { select: { id: true, name: true, slug: true } },
            user: {
              select: {
                id: true,
                email: true,
                firstName: true,
                lastName: true,
                phone: true,
                isActive: true,
              },
            },
            memberRoles: { include: { role: true } },
          },
        });
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'MEMBERSHIP_UPSERTED',
      entityType: 'ResidentialMember',
      entityId: membership?.id ?? null,
      metadata: {
        targetUserId: input.userId,
        roles: uniqueRoles,
        status: nextStatus,
      },
    });

    return membership ? this.mapMembership(membership) : null;
  }

  async update(id: string, dto: UpdateMembershipDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);

    const existing = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) =>
        tx.residentialMember.findFirst({
          where: { id, residentialId },
          include: { memberRoles: { include: { role: true } } },
        }),
    );
    if (!existing) {
      throw new NotFoundException('Membresía no encontrada en el residencial activo');
    }

    const roles = dto.roles ?? existing.memberRoles.map((mr) => mr.role.code as RoleCode);
    return this.upsertMembership(
      {
        userId: existing.userId,
        residentialId,
        roles,
        status: dto.status ?? (existing.status as MembershipStatus),
      },
      actor,
    );
  }

  async deactivate(id: string, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);

    const existing = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const found = await tx.residentialMember.findFirst({
          where: { id, residentialId },
        });
        if (!found) {
          throw new NotFoundException('Membresía no encontrada en el residencial activo');
        }

        if (found.userId === actor.userId && !actor.isPlatformAdmin) {
          throw new BadRequestException(
            'No puede desactivar su propia membresía en este residencial',
          );
        }

        await tx.residentialMember.update({
          where: { id_residentialId: { id, residentialId } },
          data: { status: MembershipStatus.INACTIVE },
        });

        await tx.refreshSession.updateMany({
          where: {
            userId: found.userId,
            activeResidentialId: residentialId,
            revokedAt: null,
          },
          data: { activeResidentialId: null },
        });
        return found;
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'MEMBERSHIP_DEACTIVATED',
      entityType: 'ResidentialMember',
      entityId: id,
      metadata: { targetUserId: existing.userId },
    });

    return { message: 'Membresía desactivada en el residencial activo' };
  }

  private mapMembership(m: {
    id: string;
    residentialId: string;
    userId: string;
    status: string;
    createdAt: Date;
    updatedAt: Date;
    residential: { id: string; name: string; slug: string };
    user: {
      id: string;
      email: string;
      firstName: string;
      lastName: string;
      phone: string | null;
      isActive: boolean;
    };
    memberRoles: Array<{ role: { code: string } }>;
  }) {
    return {
      id: m.id,
      residentialId: m.residentialId,
      userId: m.userId,
      status: m.status as MembershipStatus,
      residential: m.residential,
      user: m.user,
      roles: m.memberRoles.map((mr) => mr.role.code as RoleCode),
      createdAt: m.createdAt.toISOString(),
      updatedAt: m.updatedAt.toISOString(),
    };
  }
}

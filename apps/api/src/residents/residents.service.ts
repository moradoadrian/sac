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
import { TenantPolicyService } from '../common/policies/tenant-policy.service';
import { parseAndValidateValidityRange } from '../common/dto/transformers';
import { RequestUser } from '../common/interfaces/request-user.interface';
import {
  CreatePropertyResidentDto,
  QueryResidentsDto,
  UpdatePropertyResidentDto,
} from './dto/residents.dto';

@Injectable()
export class ResidentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly tenantPolicy: TenantPolicyService,
  ) {}

  async create(dto: CreatePropertyResidentDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const { validFromDate, validUntilDate } = parseAndValidateValidityRange(
      dto.validFrom,
      dto.validUntil,
    );

    const created = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        // 1. Verificar que la vivienda pertenece estrictamente al residencial activo
        const property = await tx.property.findFirst({
          where: { id: dto.propertyId, residentialId },
        });
        if (!property) {
          throw new NotFoundException('La vivienda especificada no pertenece a este residencial');
        }

        // 2. Verificar que el usuario existe y es miembro del residencial activo
        const user = await tx.user.findUnique({ where: { id: dto.userId } });
        if (!user) {
          throw new NotFoundException('Usuario no encontrado');
        }

        const existingMembership = await tx.residentialMember.findUnique({
          where: { residentialId_userId: { residentialId, userId: dto.userId } },
        });
        if (!existingMembership && !actor.isPlatformAdmin) {
          throw new ForbiddenException(
            'El usuario debe tener membresía en este residencial antes de asociarlo a una vivienda',
          );
        }

        const existingLink = await tx.propertyResident.findUnique({
          where: {
            residentialId_propertyId_userId: {
              residentialId,
              propertyId: dto.propertyId,
              userId: dto.userId,
            },
          },
        });
        if (existingLink) {
          throw new ConflictException(
            existingLink.isActive
              ? 'Este usuario ya se encuentra asociado a la vivienda seleccionada'
              : 'Este usuario ya tiene un registro inactivo en esta vivienda; reactívelo desde la tabla de residentes',
          );
        }

        const residentRole = await tx.role.findFirst({
          where: { code: RoleCode.RESIDENT, isSystem: true },
        });

        let membership = existingMembership;
        if (!membership) {
          membership = await tx.residentialMember.create({
            data: {
              residentialId,
              userId: dto.userId,
              status: MembershipStatus.ACTIVE,
            },
          });
        }

        if (residentRole) {
          await tx.memberRole.upsert({
            where: { memberId_roleId: { memberId: membership.id, roleId: residentRole.id } },
            update: {},
            create: {
              residentialId,
              memberId: membership.id,
              roleId: residentRole.id,
            },
          });
        }

        if (dto.isPrimary) {
          await tx.propertyResident.updateMany({
            where: { residentialId, propertyId: dto.propertyId, isPrimary: true },
            data: { isPrimary: false },
          });
        }

        return tx.propertyResident.create({
          data: {
            residentialId,
            propertyId: dto.propertyId,
            userId: dto.userId,
            relationship: dto.relationship,
            isPrimary: dto.isPrimary ?? false,
            canCreateInvitations: dto.canCreateInvitations ?? true,
            validFrom: validFromDate ?? null,
            validUntil: validUntilDate ?? null,
            isActive: true,
          },
          include: {
            property: { select: { id: true, identifier: true, type: true } },
            member: {
              include: {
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
              },
            },
          },
        });
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'PROPERTY_RESIDENT_CREATED',
      entityType: 'PropertyResident',
      entityId: created.id,
      metadata: {
        propertyId: dto.propertyId,
        userId: dto.userId,
        relationship: dto.relationship,
        isPrimary: created.isPrimary,
        validFrom: created.validFrom?.toISOString() ?? null,
        validUntil: created.validUntil?.toISOString() ?? null,
      },
    });

    return this.mapResident(created);
  }

  async findAll(query: QueryResidentsDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.PropertyResidentWhereInput = { residentialId };

    const isAdmin =
      actor.isPlatformAdmin || actor.activeRoles.includes(RoleCode.ADMIN);

    if (query.relationship) {
      where.relationship = query.relationship;
    }
    if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    }
    if (query.onlyCurrentlyValid) {
      const now = new Date();
      where.isActive = true;
      where.AND = [
        { OR: [{ validFrom: null }, { validFrom: { lte: now } }] },
        { OR: [{ validUntil: null }, { validUntil: { gte: now } }] },
      ];
    }
    if (query.search?.trim()) {
      const term = query.search.trim();
      where.OR = [
        { property: { identifier: { contains: term, mode: 'insensitive' } } },
        { member: { user: { firstName: { contains: term, mode: 'insensitive' } } } },
        { member: { user: { lastName: { contains: term, mode: 'insensitive' } } } },
        { member: { user: { email: { contains: term, mode: 'insensitive' } } } },
      ];
    }

    const [items, total] = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        if (!isAdmin) {
          const ownProperties = await tx.propertyResident.findMany({
            where: { residentialId, userId: actor.userId, isActive: true },
            select: { propertyId: true },
          });
          where.propertyId = { in: ownProperties.map((p) => p.propertyId) };
        }

        if (query.propertyId) {
          if (!isAdmin) {
            const allowed = Array.isArray((where.propertyId as { in?: string[] })?.in)
              ? (where.propertyId as { in: string[] }).in
              : [];
            if (!allowed.includes(query.propertyId)) {
              throw new ForbiddenException('No tiene acceso a los integrantes de esta vivienda');
            }
          }
          where.propertyId = query.propertyId;
        }

        return Promise.all([
          tx.propertyResident.findMany({
            where,
            include: {
              property: { select: { id: true, identifier: true, type: true } },
              member: {
                include: {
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
                },
              },
            },
            orderBy: [{ isPrimary: 'desc' }, { createdAt: 'desc' }],
            skip,
            take: limit,
          }),
          tx.propertyResident.count({ where }),
        ]);
      },
    );

    return {
      items: items.map((r) => this.mapResident(r)),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async findByProperty(propertyId: string, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);

    const items = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const property = await tx.property.findFirst({
          where: { id: propertyId, residentialId },
        });
        if (!property) {
          throw new NotFoundException('Vivienda no encontrada en este residencial');
        }

        const isAdmin = actor.isPlatformAdmin || actor.activeRoles.includes(RoleCode.ADMIN);
        if (!isAdmin) {
          const memberLink = await tx.propertyResident.findFirst({
            where: { residentialId, propertyId, userId: actor.userId, isActive: true },
          });
          if (!memberLink) {
            throw new ForbiddenException('No pertenece a esta vivienda');
          }
        }

        return tx.propertyResident.findMany({
          where: { residentialId, propertyId },
          include: {
            property: { select: { id: true, identifier: true, type: true } },
            member: {
              include: {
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
              },
            },
          },
          orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
        });
      },
    );

    return items.map((r) => this.mapResident(r));
  }

  async update(id: string, dto: UpdatePropertyResidentDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);

    const updated = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const existing = await tx.propertyResident.findFirst({
          where: { id, residentialId },
        });
        if (!existing) {
          throw new NotFoundException('Registro de residente no encontrado en este residencial');
        }

        if (dto.isActive === false && dto.isPrimary === true) {
          throw new BadRequestException('Un residente inactivo no puede marcarse como principal');
        }

        const effectiveValidFrom = dto.validFrom !== undefined ? dto.validFrom : existing.validFrom;
        const effectiveValidUntil = dto.validUntil !== undefined ? dto.validUntil : existing.validUntil;
        parseAndValidateValidityRange(effectiveValidFrom, effectiveValidUntil);
        const { validFromDate, validUntilDate } = parseAndValidateValidityRange(
          dto.validFrom,
          dto.validUntil,
        );

        if (dto.isPrimary === true) {
          await tx.propertyResident.updateMany({
            where: {
              residentialId,
              propertyId: existing.propertyId,
              id: { not: id },
              isPrimary: true,
            },
            data: { isPrimary: false },
          });
        }

        return tx.propertyResident.update({
          where: { id },
          data: {
            relationship: dto.relationship,
            isPrimary: dto.isActive === false ? false : dto.isPrimary,
            canCreateInvitations: dto.canCreateInvitations,
            isActive: dto.isActive,
            validFrom: validFromDate,
            validUntil: validUntilDate,
          },
          include: {
            property: { select: { id: true, identifier: true, type: true } },
            member: {
              include: {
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
              },
            },
          },
        });
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'PROPERTY_RESIDENT_UPDATED',
      entityType: 'PropertyResident',
      entityId: id,
      metadata: { updatedFields: Object.keys(dto) },
    });

    return this.mapResident(updated);
  }

  async toggleStatus(id: string, isActive: boolean, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);

    const { existing, updated } = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const found = await tx.propertyResident.findFirst({
          where: { id, residentialId },
        });
        if (!found) {
          throw new NotFoundException('Registro de residente no encontrado en este residencial');
        }

        const saved = await tx.propertyResident.update({
          where: { id },
          data: {
            isActive,
            ...(isActive ? {} : { isPrimary: false }),
          },
          include: {
            property: { select: { id: true, identifier: true, type: true } },
            member: {
              include: {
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
              },
            },
          },
        });
        return { existing: found, updated: saved };
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: isActive ? 'PROPERTY_RESIDENT_ACTIVATED' : 'PROPERTY_RESIDENT_DEACTIVATED',
      entityType: 'PropertyResident',
      entityId: id,
      metadata: { propertyId: existing.propertyId, userId: existing.userId, isActive },
    });

    return this.mapResident(updated);
  }

  /**
   * Baja lógica: preserva el historial del residente en la vivienda sin eliminar físicamente registros.
   */
  async remove(id: string, actor: RequestUser) {
    const resident = await this.toggleStatus(id, false, actor);
    return {
      message: 'Residente desactivado mediante baja lógica (historial preservado)',
      resident,
    };
  }

  private mapResident(r: {
    id: string;
    residentialId: string;
    propertyId: string;
    userId: string;
    relationship: string;
    isPrimary: boolean;
    canCreateInvitations: boolean;
    isActive: boolean;
    validFrom: Date | null;
    validUntil: Date | null;
    createdAt: Date;
    updatedAt: Date;
    property: { id: string; identifier: string; type: string };
    member: {
      user: {
        id: string;
        email: string;
        firstName: string;
        lastName: string;
        phone: string | null;
        isActive: boolean;
      };
    };
  }) {
    return {
      id: r.id,
      residentialId: r.residentialId,
      propertyId: r.propertyId,
      userId: r.userId,
      relationship: r.relationship,
      isPrimary: r.isPrimary,
      canCreateInvitations: r.canCreateInvitations,
      isActive: r.isActive,
      validFrom: r.validFrom ? r.validFrom.toISOString() : null,
      validUntil: r.validUntil ? r.validUntil.toISOString() : null,
      property: r.property,
      user: r.member.user,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }
}

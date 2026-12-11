import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { RoleCode } from '@sac/shared-types';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { TenantPolicyService } from '../common/policies/tenant-policy.service';
import { RequestUser } from '../common/interfaces/request-user.interface';
import {
  CreatePropertyDto,
  QueryPropertiesDto,
  UpdatePropertyDto,
} from './dto/properties.dto';

@Injectable()
export class PropertiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly tenantPolicy: TenantPolicyService,
  ) {}

  async create(dto: CreatePropertyDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const identifier = dto.identifier.trim();

    const property = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const duplicate = await tx.property.findFirst({
          where: {
            residentialId,
            identifier: { equals: identifier, mode: 'insensitive' },
          },
        });
        if (duplicate) {
          throw new ConflictException(
            `Ya existe una vivienda registrada con el identificador '${identifier}' en este residencial`,
          );
        }

        return tx.property.create({
          data: {
            residentialId,
            identifier,
            type: dto.type,
            street: dto.street?.trim() || null,
            building: dto.building?.trim() || null,
            floor: dto.floor?.trim() || null,
            notes: dto.notes?.trim() || null,
            isActive: true,
          },
          include: {
            _count: {
              select: {
                propertyResidents: { where: { isActive: true } },
                authorizedContacts: { where: { isActive: true } },
              },
            },
          },
        });
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'PROPERTY_CREATED',
      entityType: 'Property',
      entityId: property.id,
      metadata: { identifier: property.identifier, type: property.type },
    });

    return this.mapProperty(property);
  }

  async findAll(query: QueryPropertiesDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.PropertyWhereInput = { residentialId };

    // Si el actor es únicamente RESIDENT, solo puede consultar sus propias viviendas
    const isAdminOrGuard =
      actor.isPlatformAdmin ||
      actor.activeRoles.includes(RoleCode.ADMIN) ||
      actor.activeRoles.includes(RoleCode.GUARD);

    if (!isAdminOrGuard) {
      where.propertyResidents = {
        some: {
          residentialId,
          userId: actor.userId,
          isActive: true,
        },
      };
    }

    if (query.type) {
      where.type = query.type;
    }
    if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    }
    if (query.search?.trim()) {
      const term = query.search.trim();
      where.OR = [
        { identifier: { contains: term, mode: 'insensitive' } },
        { street: { contains: term, mode: 'insensitive' } },
        { building: { contains: term, mode: 'insensitive' } },
      ];
    }

    const [items, total] = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) =>
        Promise.all([
          tx.property.findMany({
            where,
            include: {
              _count: {
                select: {
                  propertyResidents: { where: { isActive: true } },
                  authorizedContacts: { where: { isActive: true } },
                },
              },
            },
            orderBy: [{ identifier: 'asc' }],
            skip,
            take: limit,
          }),
          tx.property.count({ where }),
        ]),
    );

    return {
      items: items.map((p) => this.mapProperty(p)),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async findOne(id: string, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);

    const isAdminOrGuard =
      actor.isPlatformAdmin ||
      actor.activeRoles.includes(RoleCode.ADMIN) ||
      actor.activeRoles.includes(RoleCode.GUARD);

    const property = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) =>
        tx.property.findFirst({
          where: {
            id,
            residentialId,
            ...(!isAdminOrGuard
              ? {
                  propertyResidents: {
                    some: { residentialId, userId: actor.userId, isActive: true },
                  },
                }
              : {}),
          },
          include: {
            _count: {
              select: {
                propertyResidents: { where: { isActive: true } },
                authorizedContacts: { where: { isActive: true } },
              },
            },
            propertyResidents: {
              where: { residentialId, isActive: true },
              include: {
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
            },
            authorizedContacts: {
              where: { residentialId, isActive: true },
              orderBy: { fullName: 'asc' },
            },
          },
        }),
    );

    if (!property) {
      throw new NotFoundException('Vivienda no encontrada en este residencial');
    }

    return {
      ...this.mapProperty(property),
      residents: property.propertyResidents.map((pr) => ({
        id: pr.id,
        residentialId: pr.residentialId,
        propertyId: pr.propertyId,
        userId: pr.userId,
        relationship: pr.relationship,
        isPrimary: pr.isPrimary,
        canCreateInvitations: pr.canCreateInvitations,
        isActive: pr.isActive,
        validFrom: pr.validFrom ? pr.validFrom.toISOString() : null,
        validUntil: pr.validUntil ? pr.validUntil.toISOString() : null,
        user: pr.member.user,
      })),
      authorizedContacts: property.authorizedContacts.map((c) => ({
        id: c.id,
        residentialId: c.residentialId,
        propertyId: c.propertyId,
        fullName: c.fullName,
        phone: c.phone,
        email: c.email,
        relationship: c.relationship,
        notes: c.notes,
        isActive: c.isActive,
        validFrom: c.validFrom ? c.validFrom.toISOString() : null,
        validUntil: c.validUntil ? c.validUntil.toISOString() : null,
      })),
    };
  }

  async update(id: string, dto: UpdatePropertyDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);

    const updated = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const existing = await tx.property.findFirst({
          where: { id, residentialId },
        });
        if (!existing) {
          throw new NotFoundException('Vivienda no encontrada en este residencial');
        }

        if (dto.identifier && dto.identifier.trim().toLowerCase() !== existing.identifier.toLowerCase()) {
          const duplicate = await tx.property.findFirst({
            where: {
              residentialId,
              id: { not: id },
              identifier: { equals: dto.identifier.trim(), mode: 'insensitive' },
            },
          });
          if (duplicate) {
            throw new ConflictException(
              `Ya existe otra vivienda con el identificador '${dto.identifier.trim()}'`,
            );
          }
        }

        return tx.property.update({
          where: { id_residentialId: { id, residentialId } },
          data: {
            identifier: dto.identifier?.trim(),
            type: dto.type,
            street: dto.street !== undefined ? dto.street.trim() || null : undefined,
            building: dto.building !== undefined ? dto.building.trim() || null : undefined,
            floor: dto.floor !== undefined ? dto.floor.trim() || null : undefined,
            notes: dto.notes !== undefined ? dto.notes.trim() || null : undefined,
          },
          include: {
            _count: {
              select: {
                propertyResidents: { where: { isActive: true } },
                authorizedContacts: { where: { isActive: true } },
              },
            },
          },
        });
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'PROPERTY_UPDATED',
      entityType: 'Property',
      entityId: id,
      metadata: { updatedFields: Object.keys(dto) },
    });

    return this.mapProperty(updated);
  }

  async toggleStatus(id: string, isActive: boolean, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);

    const updated = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const existing = await tx.property.findFirst({
          where: { id, residentialId },
        });
        if (!existing) {
          throw new NotFoundException('Vivienda no encontrada en este residencial');
        }

        return tx.property.update({
          where: { id_residentialId: { id, residentialId } },
          data: { isActive },
          include: {
            _count: {
              select: {
                propertyResidents: { where: { isActive: true } },
                authorizedContacts: { where: { isActive: true } },
              },
            },
          },
        });
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: isActive ? 'PROPERTY_ACTIVATED' : 'PROPERTY_DEACTIVATED',
      entityType: 'Property',
      entityId: id,
      metadata: { isActive },
    });

    return this.mapProperty(updated);
  }

  async softDelete(id: string, actor: RequestUser) {
    const property = await this.toggleStatus(id, false, actor);
    return {
      message: 'Vivienda desactivada mediante baja lógica (historial preservado)',
      property,
    };
  }

  private mapProperty(p: {
    id: string;
    residentialId: string;
    identifier: string;
    type: string;
    street: string | null;
    building: string | null;
    floor: string | null;
    notes: string | null;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
    _count?: { propertyResidents: number; authorizedContacts?: number };
  }) {
    return {
      id: p.id,
      residentialId: p.residentialId,
      identifier: p.identifier,
      type: p.type,
      street: p.street,
      building: p.building,
      floor: p.floor,
      notes: p.notes,
      isActive: p.isActive,
      residentsCount: p._count?.propertyResidents ?? 0,
      authorizedContactsCount: p._count?.authorizedContacts ?? 0,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    };
  }
}

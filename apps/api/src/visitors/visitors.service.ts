import {
  BadRequestException,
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
import { CreateVisitorDto, QueryVisitorsDto, UpdateVisitorDto } from './dto/visitors.dto';

@Injectable()
export class VisitorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly tenantPolicy: TenantPolicyService,
  ) {}

  async create(dto: CreateVisitorDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const fullName = dto.fullName.trim();
    const phone = dto.phone?.trim() || null;

    if (dto.documentLast4 && !dto.documentType) {
      throw new BadRequestException(
        'Si proporciona los últimos dígitos del documento, indique también el tipo de documento',
      );
    }

    const visitor = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        if (phone) {
          const duplicate = await tx.visitor.findFirst({
            where: {
              residentialId,
              fullName: { equals: fullName, mode: 'insensitive' },
              phone,
            },
          });
          if (duplicate) {
            throw new ConflictException(
              `Ya existe un visitante registrado con el nombre '${fullName}' y teléfono '${phone}' en este residencial`,
            );
          }
        }

        return tx.visitor.create({
          data: {
            residentialId,
            fullName,
            phone,
            email: dto.email?.trim().toLowerCase() || null,
            documentType: dto.documentType?.trim() || null,
            documentLast4: dto.documentLast4?.trim().slice(-4) || null,
            notes: dto.notes?.trim() || null,
            isActive: true,
          },
          include: {
            _count: { select: { invitations: true } },
          },
        });
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'VISITOR_CREATED',
      entityType: 'Visitor',
      entityId: visitor.id,
      metadata: {
        hasPhone: Boolean(phone),
        documentType: visitor.documentType,
      },
    });

    return this.mapVisitor(visitor);
  }

  async findAll(query: QueryVisitorsDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.VisitorWhereInput = { residentialId };

    if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    }

    if (query.search?.trim()) {
      const term = query.search.trim();
      where.OR = [
        { fullName: { contains: term, mode: 'insensitive' } },
        { phone: { contains: term, mode: 'insensitive' } },
        { email: { contains: term, mode: 'insensitive' } },
      ];
    }

    const [items, total] = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) =>
        Promise.all([
          tx.visitor.findMany({
            where,
            include: {
              _count: { select: { invitations: true } },
            },
            orderBy: [{ isActive: 'desc' }, { fullName: 'asc' }],
            skip,
            take: limit,
          }),
          tx.visitor.count({ where }),
        ]),
    );

    return {
      items: items.map((v) => this.mapVisitor(v)),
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

    const visitor = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) =>
        tx.visitor.findFirst({
          where: { id, residentialId },
          include: {
            _count: { select: { invitations: true } },
            invitations: {
              where: {
                residentialId,
                ...(!isAdminOrGuard ? { createdByUserId: actor.userId } : {}),
              },
              include: {
                property: { select: { id: true, identifier: true, type: true } },
              },
              orderBy: { createdAt: 'desc' },
              take: 20,
            },
          },
        }),
    );

    if (!visitor) {
      throw new NotFoundException('Visitante no encontrado en este residencial');
    }

    return {
      ...this.mapVisitor(visitor),
      invitations: visitor.invitations.map((inv) => ({
        id: inv.id,
        type: inv.type,
        status: inv.status,
        validFrom: inv.validFrom.toISOString(),
        validUntil: inv.validUntil.toISOString(),
        entriesCount: inv.entriesCount,
        maxEntries: inv.maxEntries,
        property: inv.property,
        createdAt: inv.createdAt.toISOString(),
      })),
    };
  }

  async update(id: string, dto: UpdateVisitorDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);

    const updated = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const existing = await tx.visitor.findFirst({
          where: { id, residentialId },
        });
        if (!existing) {
          throw new NotFoundException('Visitante no encontrado en este residencial');
        }

        const nextName = dto.fullName !== undefined ? dto.fullName.trim() : existing.fullName;
        const nextPhone =
          dto.phone !== undefined ? dto.phone.trim() || null : existing.phone;

        if (nextPhone) {
          const duplicate = await tx.visitor.findFirst({
            where: {
              residentialId,
              id: { not: id },
              fullName: { equals: nextName, mode: 'insensitive' },
              phone: nextPhone,
            },
          });
          if (duplicate) {
            throw new ConflictException(
              `Ya existe otro visitante registrado con el nombre '${nextName}' y teléfono '${nextPhone}'`,
            );
          }
        }

        return tx.visitor.update({
          where: { id_residentialId: { id, residentialId } },
          data: {
            fullName: dto.fullName?.trim(),
            phone: dto.phone !== undefined ? dto.phone.trim() || null : undefined,
            email: dto.email !== undefined ? dto.email.trim().toLowerCase() || null : undefined,
            documentType:
              dto.documentType !== undefined ? dto.documentType.trim() || null : undefined,
            documentLast4:
              dto.documentLast4 !== undefined
                ? dto.documentLast4.trim().slice(-4) || null
                : undefined,
            notes: dto.notes !== undefined ? dto.notes.trim() || null : undefined,
            isActive: dto.isActive,
          },
          include: {
            _count: { select: { invitations: true } },
          },
        });
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'VISITOR_UPDATED',
      entityType: 'Visitor',
      entityId: id,
      metadata: { updatedFields: Object.keys(dto) },
    });

    return this.mapVisitor(updated);
  }

  async toggleStatus(id: string, isActive: boolean, actor: RequestUser) {
    return this.update(id, { isActive }, actor);
  }

  async softDelete(id: string, actor: RequestUser) {
    const visitor = await this.toggleStatus(id, false, actor);
    return {
      message: 'Visitante desactivado mediante baja lógica (historial preservado)',
      visitor,
    };
  }

  private mapVisitor(v: {
    id: string;
    residentialId: string;
    fullName: string;
    phone: string | null;
    email: string | null;
    documentType: string | null;
    documentLast4: string | null;
    notes: string | null;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
    _count?: { invitations: number };
  }) {
    return {
      id: v.id,
      residentialId: v.residentialId,
      fullName: v.fullName,
      phone: v.phone,
      email: v.email,
      documentType: v.documentType,
      documentLast4: v.documentLast4,
      notes: v.notes,
      isActive: v.isActive,
      invitationsCount: v._count?.invitations ?? 0,
      createdAt: v.createdAt.toISOString(),
      updatedAt: v.updatedAt.toISOString(),
    };
  }
}

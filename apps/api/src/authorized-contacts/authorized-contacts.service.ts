import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { RoleCode } from '@sac/shared-types';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { TenantPolicyService } from '../common/policies/tenant-policy.service';
import { parseAndValidateValidityRange } from '../common/dto/transformers';
import { RequestUser } from '../common/interfaces/request-user.interface';
import {
  CreateAuthorizedContactDto,
  QueryAuthorizedContactsDto,
  UpdateAuthorizedContactDto,
} from './dto/authorized-contacts.dto';

@Injectable()
export class AuthorizedContactsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly tenantPolicy: TenantPolicyService,
  ) {}

  async create(dto: CreateAuthorizedContactDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const { validFromDate, validUntilDate } = parseAndValidateValidityRange(
      dto.validFrom,
      dto.validUntil,
    );

    const normalizedPhone = dto.phone.trim();
    const actorHasMembership = actor.allowedResidentialIds.includes(residentialId);

    const created = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const property = await tx.property.findFirst({
          where: { id: dto.propertyId, residentialId },
        });
        if (!property) {
          throw new NotFoundException('La vivienda especificada no pertenece a este residencial');
        }

        await this.assertCanManagePropertyContact(actor, residentialId, dto.propertyId, tx);

        const duplicate = await tx.authorizedContact.findUnique({
          where: {
            residentialId_propertyId_phone: {
              residentialId,
              propertyId: dto.propertyId,
              phone: normalizedPhone,
            },
          },
        });
        if (duplicate) {
          throw new ConflictException(
            `Ya existe un contacto autorizado con el teléfono '${normalizedPhone}' en esta vivienda`,
          );
        }

        return tx.authorizedContact.create({
          data: {
            residentialId,
            propertyId: dto.propertyId,
            fullName: dto.fullName.trim(),
            phone: normalizedPhone,
            email: dto.email?.trim().toLowerCase() || null,
            relationship: dto.relationship.trim(),
            notes: dto.notes?.trim() || null,
            isActive: true,
            validFrom: validFromDate ?? null,
            validUntil: validUntilDate ?? null,
            createdByUserId: actorHasMembership ? actor.userId : null,
          },
          include: {
            property: { select: { id: true, identifier: true, type: true } },
          },
        });
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'AUTHORIZED_CONTACT_CREATED',
      entityType: 'AuthorizedContact',
      entityId: created.id,
      metadata: {
        propertyId: created.propertyId,
        relationship: created.relationship,
        validFrom: created.validFrom?.toISOString() ?? null,
        validUntil: created.validUntil?.toISOString() ?? null,
      },
    });

    return this.mapContact(created);
  }

  async findAll(query: QueryAuthorizedContactsDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.AuthorizedContactWhereInput = { residentialId };

    const isAdminOrGuard =
      actor.isPlatformAdmin ||
      actor.activeRoles.includes(RoleCode.ADMIN) ||
      actor.activeRoles.includes(RoleCode.GUARD);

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
        { fullName: { contains: term, mode: 'insensitive' } },
        { phone: { contains: term, mode: 'insensitive' } },
        { email: { contains: term, mode: 'insensitive' } },
        { relationship: { contains: term, mode: 'insensitive' } },
        { property: { identifier: { contains: term, mode: 'insensitive' } } },
      ];
    }

    const [items, total] = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        if (!isAdminOrGuard) {
          const ownProperties = await tx.propertyResident.findMany({
            where: { residentialId, userId: actor.userId, isActive: true },
            select: { propertyId: true },
          });
          where.propertyId = { in: ownProperties.map((p) => p.propertyId) };
        }

        if (query.propertyId) {
          if (!isAdminOrGuard) {
            const allowed = Array.isArray((where.propertyId as { in?: string[] })?.in)
              ? (where.propertyId as { in: string[] }).in
              : [];
            if (!allowed.includes(query.propertyId)) {
              throw new ForbiddenException('No tiene acceso a los contactos de esta vivienda');
            }
          }
          where.propertyId = query.propertyId;
        }

        return Promise.all([
          tx.authorizedContact.findMany({
            where,
            include: {
              property: { select: { id: true, identifier: true, type: true } },
            },
            orderBy: [{ isActive: 'desc' }, { fullName: 'asc' }],
            skip,
            take: limit,
          }),
          tx.authorizedContact.count({ where }),
        ]);
      },
    );

    return {
      items: items.map((c) => this.mapContact(c)),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async findOne(id: string, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const contact = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const found = await tx.authorizedContact.findFirst({
          where: { id, residentialId },
          include: {
            property: { select: { id: true, identifier: true, type: true } },
          },
        });
        if (!found) {
          throw new NotFoundException('Contacto autorizado no encontrado en este residencial');
        }

        const isAdminOrGuard =
          actor.isPlatformAdmin ||
          actor.activeRoles.includes(RoleCode.ADMIN) ||
          actor.activeRoles.includes(RoleCode.GUARD);
        if (!isAdminOrGuard) {
          await this.assertCanManagePropertyContact(actor, residentialId, found.propertyId, tx);
        }
        return found;
      },
    );

    return this.mapContact(contact);
  }

  async update(id: string, dto: UpdateAuthorizedContactDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const updated = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const existing = await tx.authorizedContact.findFirst({
          where: { id, residentialId },
        });
        if (!existing) {
          throw new NotFoundException('Contacto autorizado no encontrado en este residencial');
        }

        await this.assertCanManagePropertyContact(actor, residentialId, existing.propertyId, tx);

        const effectiveValidFrom = dto.validFrom !== undefined ? dto.validFrom : existing.validFrom;
        const effectiveValidUntil = dto.validUntil !== undefined ? dto.validUntil : existing.validUntil;
        parseAndValidateValidityRange(effectiveValidFrom, effectiveValidUntil);
        const { validFromDate, validUntilDate } = parseAndValidateValidityRange(
          dto.validFrom,
          dto.validUntil,
        );

        if (dto.phone && dto.phone.trim() !== existing.phone) {
          const dup = await tx.authorizedContact.findUnique({
            where: {
              residentialId_propertyId_phone: {
                residentialId,
                propertyId: existing.propertyId,
                phone: dto.phone.trim(),
              },
            },
          });
          if (dup) {
            throw new ConflictException(
              `Ya existe otro contacto autorizado con el teléfono '${dto.phone.trim()}' en esta vivienda`,
            );
          }
        }

        return tx.authorizedContact.update({
          where: { id_residentialId: { id, residentialId } },
          data: {
            fullName: dto.fullName?.trim(),
            phone: dto.phone?.trim(),
            email: dto.email !== undefined ? dto.email.trim().toLowerCase() || null : undefined,
            relationship: dto.relationship?.trim(),
            notes: dto.notes !== undefined ? dto.notes.trim() || null : undefined,
            isActive: dto.isActive,
            validFrom: validFromDate,
            validUntil: validUntilDate,
          },
          include: {
            property: { select: { id: true, identifier: true, type: true } },
          },
        });
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'AUTHORIZED_CONTACT_UPDATED',
      entityType: 'AuthorizedContact',
      entityId: id,
      metadata: { updatedFields: Object.keys(dto) },
    });

    return this.mapContact(updated);
  }

  async toggleStatus(id: string, isActive: boolean, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const { existing, updated } = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const found = await tx.authorizedContact.findFirst({
          where: { id, residentialId },
        });
        if (!found) {
          throw new NotFoundException('Contacto autorizado no encontrado en este residencial');
        }

        await this.assertCanManagePropertyContact(actor, residentialId, found.propertyId, tx);

        const saved = await tx.authorizedContact.update({
          where: { id_residentialId: { id, residentialId } },
          data: { isActive },
          include: {
            property: { select: { id: true, identifier: true, type: true } },
          },
        });
        return { existing: found, updated: saved };
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: isActive ? 'AUTHORIZED_CONTACT_ACTIVATED' : 'AUTHORIZED_CONTACT_DEACTIVATED',
      entityType: 'AuthorizedContact',
      entityId: id,
      metadata: { propertyId: existing.propertyId, isActive },
    });

    return this.mapContact(updated);
  }

  async softDelete(id: string, actor: RequestUser) {
    const contact = await this.toggleStatus(id, false, actor);
    return {
      message: 'Contacto autorizado desactivado mediante baja lógica (historial preservado)',
      contact,
    };
  }

  private async assertCanManagePropertyContact(
    actor: RequestUser,
    residentialId: string,
    propertyId: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    if (actor.isPlatformAdmin || actor.activeRoles.includes(RoleCode.ADMIN)) {
      return;
    }
    const residentLink = await tx.propertyResident.findFirst({
      where: { residentialId, propertyId, userId: actor.userId, isActive: true },
    });
    if (!residentLink) {
      throw new ForbiddenException(
        'Solo puede administrar contactos autorizados de viviendas donde usted es residente activo',
      );
    }
  }

  private mapContact(c: {
    id: string;
    residentialId: string;
    propertyId: string;
    fullName: string;
    phone: string;
    email: string | null;
    relationship: string;
    notes: string | null;
    isActive: boolean;
    validFrom: Date | null;
    validUntil: Date | null;
    createdByUserId: string | null;
    createdAt: Date;
    updatedAt: Date;
    property: { id: string; identifier: string; type: string };
  }) {
    return {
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
      createdByUserId: c.createdByUserId,
      property: c.property,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    };
  }
}

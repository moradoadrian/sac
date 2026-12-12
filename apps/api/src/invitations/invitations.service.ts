import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InvitationEventType, Prisma } from '@prisma/client';
import {
  AccessDirection,
  AccessEventResult,
  InvitationQrMetaResponse,
  InvitationStatus,
  InvitationType,
  InvitationValidationCode,
  InvitationWithQrResponse,
  PropertyType,
  RoleCode,
  ValidateInvitationResponse,
  VehicleType,
} from '@sac/shared-types';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { TenantPolicyService } from '../common/policies/tenant-policy.service';
import { RequestUser } from '../common/interfaces/request-user.interface';
import { normalizeLicensePlate } from '../vehicles/vehicles.service';
import { QrTokenService } from './qr-token.service';
import {
  CreateInvitationDto,
  QueryInvitationsDto,
  RevokeInvitationDto,
  ValidateQrInvitationDto,
} from './dto/invitations.dto';

interface LockedInvitationTokenRow {
  token_id: string;
  token_hash: string;
  token_expires_at: Date;
  token_used_at: Date | null;
  token_revoked_at: Date | null;
  invitation_id: string;
  property_id: string;
  visitor_id: string;
  visitor_is_active: boolean;
  property_is_active: boolean;
  invitation_status: string;
  invitation_type: string;
  valid_from: Date;
  valid_until: Date;
  max_entries: number;
  entries_count: number;
  revoked_at: Date | null;
  cancelled_at: Date | null;
}

export interface ValidateInvitationTxOutcome {
  valid: boolean;
  invitationId: string | null;
  propertyId: string | null;
  visitorId: string | null;
  duplicateOpenEntry?: boolean;
  inactiveVisitorOrProperty?: boolean;
  response: ValidateInvitationResponse;
}

export function computeEffectiveInvitationStatus(
  inv: {
    status: string;
    type: string;
    validFrom: Date;
    validUntil: Date;
    maxEntries: number;
    entriesCount: number;
    revokedAt: Date | null;
    cancelledAt: Date | null;
  },
  now = new Date(),
): InvitationStatus {
  if (inv.revokedAt || inv.status === InvitationStatus.REVOKED) {
    return InvitationStatus.REVOKED;
  }
  if (inv.cancelledAt || inv.status === InvitationStatus.CANCELLED) {
    return InvitationStatus.CANCELLED;
  }
  if (
    inv.status === InvitationStatus.USED ||
    (inv.type === InvitationType.SINGLE_USE && inv.entriesCount >= 1) ||
    inv.entriesCount >= inv.maxEntries
  ) {
    return InvitationStatus.USED;
  }
  if (inv.validUntil < now || inv.status === InvitationStatus.EXPIRED) {
    return InvitationStatus.EXPIRED;
  }
  if (inv.validFrom > now) {
    return InvitationStatus.PENDING;
  }
  return InvitationStatus.ACTIVE;
}

@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly qrTokenService: QrTokenService,
    private readonly auditService: AuditService,
    private readonly tenantPolicy: TenantPolicyService,
  ) {}

  async create(dto: CreateInvitationDto, actor: RequestUser): Promise<InvitationWithQrResponse> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const isAdmin = this.isAdmin(actor);
    const now = new Date();

    // 1. Validar fechas y tipo/límite de usos
    const validFrom = new Date(dto.validFrom);
    const validUntil = new Date(dto.validUntil);
    if (Number.isNaN(validFrom.getTime()) || Number.isNaN(validUntil.getTime())) {
      throw new BadRequestException('Las fechas de vigencia son inválidas');
    }
    if (validUntil <= validFrom) {
      throw new BadRequestException(
        'La fecha de vencimiento debe ser posterior a la fecha de inicio',
      );
    }
    if (validUntil <= now) {
      throw new BadRequestException('La fecha de vencimiento debe estar en el futuro');
    }

    const type = dto.type ?? InvitationType.SINGLE_USE;
    let maxEntries = dto.maxEntries ?? 1;
    if (type === InvitationType.SINGLE_USE) {
      maxEntries = 1;
    } else if (maxEntries < 2) {
      throw new BadRequestException(
        'Las invitaciones MULTIPLE_USE deben permitir al menos 2 usos (maxEntries >= 2)',
      );
    }

    if (!dto.visitorId && !dto.newVisitor) {
      throw new BadRequestException('Debe seleccionar un visitante existente o registrar uno nuevo');
    }
    if (dto.visitorId && dto.newVisitor) {
      throw new BadRequestException('Especifique visitorId o newVisitor, no ambos al mismo tiempo');
    }

    // 4. Generar token QR criptográfico (solo hash en BD)
    const { rawToken, tokenHash } = this.qrTokenService.generate();
    const initialStatus = validFrom > now ? InvitationStatus.PENDING : InvitationStatus.ACTIVE;

    const created = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        // 2. Validar vivienda dentro del residencial activo
        const property = await tx.property.findFirst({
          where: { id: dto.propertyId, residentialId },
        });
        if (!property) {
          throw new NotFoundException('La vivienda especificada no pertenece a este residencial');
        }
        if (!property.isActive) {
          throw new BadRequestException('No se pueden crear invitaciones para una vivienda inactiva');
        }

        // 3. Validar residente responsable y autorización sobre la vivienda
        let createdByUserId = actor.userId;
        if (!isAdmin) {
          if (dto.residentUserId && dto.residentUserId !== actor.userId) {
            throw new ForbiddenException(
              'Un residente no puede crear invitaciones en nombre de otro usuario',
            );
          }
          const residentLink = await tx.propertyResident.findFirst({
            where: { residentialId, propertyId: dto.propertyId, userId: actor.userId, isActive: true },
          });
          if (!residentLink) {
            throw new ForbiddenException(
              'Solo puede generar invitaciones para viviendas donde usted es residente activo',
            );
          }
          if (!residentLink.canCreateInvitations) {
            throw new ForbiddenException(
              'No cuenta con permiso para generar invitaciones en esta vivienda',
            );
          }
          if (
            (residentLink.validFrom && residentLink.validFrom > now) ||
            (residentLink.validUntil && residentLink.validUntil < now)
          ) {
            throw new ForbiddenException('Su vigencia como residente en esta vivienda no está activa');
          }
        } else if (dto.residentUserId) {
          const residentLink = await tx.propertyResident.findFirst({
            where: {
              residentialId,
              propertyId: dto.propertyId,
              userId: dto.residentUserId,
              isActive: true,
            },
          });
          if (!residentLink) {
            throw new BadRequestException(
              'El residente indicado no está activo en la vivienda seleccionada',
            );
          }
          createdByUserId = dto.residentUserId;
        } else {
          // Si el ADMIN/SUPERADMIN no especificó residentUserId, validar si tiene membresía en este residencial
          const actorMember = await tx.residentialMember.findUnique({
            where: { residentialId_userId: { residentialId, userId: actor.userId } },
          });
          if (!actorMember) {
            const primaryResident = await tx.propertyResident.findFirst({
              where: { residentialId, propertyId: dto.propertyId, isActive: true },
              orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
            });
            if (!primaryResident) {
              throw new BadRequestException(
                'Debe especificar un residente responsable activo para esta vivienda',
              );
            }
            createdByUserId = primaryResident.userId;
          }
        }

        let visitorId = dto.visitorId;

        if (visitorId) {
          const visitor = await tx.visitor.findFirst({
            where: { id: visitorId, residentialId },
          });
          if (!visitor) {
            throw new NotFoundException('El visitante especificado no pertenece a este residencial');
          }
          if (!visitor.isActive) {
            throw new BadRequestException('No se pueden crear invitaciones para un visitante inactivo');
          }
        } else if (dto.newVisitor) {
          const fullName = dto.newVisitor.fullName.trim();
          const phone = dto.newVisitor.phone?.trim() || null;

          if (dto.newVisitor.documentLast4 && !dto.newVisitor.documentType) {
            throw new BadRequestException(
              'Si proporciona los últimos dígitos del documento, indique también el tipo de documento',
            );
          }

          const existingVisitor = phone
            ? await tx.visitor.findFirst({
                where: {
                  residentialId,
                  fullName: { equals: fullName, mode: 'insensitive' },
                  phone,
                },
              })
            : null;

          if (existingVisitor) {
            if (!existingVisitor.isActive) {
              throw new ConflictException(
                `El visitante '${fullName}' existe pero está inactivo en este residencial`,
              );
            }
            visitorId = existingVisitor.id;
          } else {
            const newVisitor = await tx.visitor.create({
              data: {
                residentialId,
                fullName,
                phone,
                email: dto.newVisitor.email?.trim().toLowerCase() || null,
                documentType: dto.newVisitor.documentType?.trim() || null,
                documentLast4: dto.newVisitor.documentLast4?.trim().slice(-4) || null,
                notes: dto.newVisitor.notes?.trim() || null,
                isActive: true,
              },
            });
            visitorId = newVisitor.id;
          }
        }

        return tx.invitation.create({
          data: {
            residentialId,
            propertyId: dto.propertyId,
            visitorId: visitorId!,
            createdByUserId,
            type,
            status: initialStatus,
            validFrom,
            validUntil,
            maxEntries,
            entriesCount: 0,
            companionsCount: dto.companionsCount ?? 0,
            purpose: dto.purpose?.trim() || null,
            notes: dto.notes?.trim() || null,
            tokens: {
              create: {
                tokenHash,
                expiresAt: validUntil,
              },
            },
            ...(dto.vehicle
              ? {
                  vehicles: {
                    create: {
                      licensePlate: normalizeLicensePlate(dto.vehicle.licensePlate),
                      vehicleType: dto.vehicle.vehicleType ?? null,
                      brand: dto.vehicle.brand?.trim() || null,
                      model: dto.vehicle.model?.trim() || null,
                      color: dto.vehicle.color?.trim() || null,
                    },
                  },
                }
              : {}),
            events: {
              create: [
                {
                  eventType: InvitationEventType.CREATED,
                  actorUserId: actor.userId,
                  metadata: { type, maxEntries, companionsCount: dto.companionsCount ?? 0 },
                },
                {
                  eventType: InvitationEventType.TOKEN_GENERATED,
                  actorUserId: actor.userId,
                },
              ],
            },
          },
          include: this.invitationInclude,
        });
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'INVITATION_CREATED',
      entityType: 'Invitation',
      entityId: created.id,
      metadata: {
        propertyId: created.propertyId,
        visitorId: created.visitorId,
        type: created.type,
        maxEntries: created.maxEntries,
      },
    });

    return {
      invitation: this.mapInvitation(created),
      qrToken: rawToken,
      tokenExpiresAt: validUntil.toISOString(),
    };
  }

  async findAll(query: QueryInvitationsDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.InvitationWhereInput = { residentialId };
    const isAdminOrGuard = this.isAdmin(actor) || actor.activeRoles.includes(RoleCode.GUARD);

    // RESIDENT solo consulta sus propias invitaciones
    if (!isAdminOrGuard) {
      where.createdByUserId = actor.userId;
    }

    if (query.propertyId) where.propertyId = query.propertyId;
    if (query.visitorId) where.visitorId = query.visitorId;
    if (query.type) where.type = query.type;
    if (query.status) {
      const now = new Date();
      if (query.status === InvitationStatus.EXPIRED) {
        where.OR = [
          { status: InvitationStatus.EXPIRED },
          {
            status: { in: [InvitationStatus.ACTIVE, InvitationStatus.PENDING] },
            validUntil: { lt: now },
          },
        ];
      } else if (query.status === InvitationStatus.PENDING) {
        where.status = { in: [InvitationStatus.PENDING, InvitationStatus.ACTIVE] };
        where.validFrom = { gt: now };
        where.validUntil = { gte: now };
      } else if (query.status === InvitationStatus.ACTIVE) {
        where.status = { in: [InvitationStatus.PENDING, InvitationStatus.ACTIVE] };
        where.validFrom = { lte: now };
        where.validUntil = { gte: now };
      } else {
        where.status = query.status;
      }
    }

    if (query.search?.trim()) {
      const term = query.search.trim();
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : []),
        {
          OR: [
            { visitor: { fullName: { contains: term, mode: 'insensitive' } } },
            { visitor: { phone: { contains: term, mode: 'insensitive' } } },
            { property: { identifier: { contains: term, mode: 'insensitive' } } },
            { purpose: { contains: term, mode: 'insensitive' } },
          ],
        },
      ];
    }

    const [items, total] = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) =>
        Promise.all([
          tx.invitation.findMany({
            where,
            include: this.invitationInclude,
            orderBy: { createdAt: 'desc' },
            skip,
            take: limit,
          }),
          tx.invitation.count({ where }),
        ]),
    );

    return {
      items: items.map((i) => this.mapInvitation(i)),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async findOne(id: string, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const invitation = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) =>
        tx.invitation.findFirst({
          where: { id, residentialId },
          include: {
            ...this.invitationInclude,
            events: {
              orderBy: { createdAt: 'desc' },
              take: 25,
            },
          },
        }),
    );
    if (!invitation) {
      throw new NotFoundException('Invitación no encontrada en este residencial');
    }

    const isAdminOrGuard = this.isAdmin(actor) || actor.activeRoles.includes(RoleCode.GUARD);
    if (!isAdminOrGuard && invitation.createdByUserId !== actor.userId) {
      throw new ForbiddenException('No tiene acceso a invitaciones de otros residentes');
    }

    return {
      ...this.mapInvitation(invitation),
      events: invitation.events.map((e) => ({
        id: e.id,
        eventType: e.eventType,
        actorUserId: e.actorUserId,
        metadata: e.metadata,
        createdAt: e.createdAt.toISOString(),
      })),
    };
  }

  /**
   * Devuelve metadatos seguros del QR sin exponer nunca el hash ni almacenar texto plano.
   */
  async getQrMetadata(id: string, actor: RequestUser): Promise<InvitationQrMetaResponse> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const invitation = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) =>
        tx.invitation.findFirst({
          where: { id, residentialId },
          include: {
            tokens: {
              where: { revokedAt: null, usedAt: null },
              orderBy: { createdAt: 'desc' },
              take: 1,
              select: { id: true, expiresAt: true },
            },
          },
        }),
    );
    if (!invitation) {
      throw new NotFoundException('Invitación no encontrada en este residencial');
    }

    const isAdminOrGuard = this.isAdmin(actor) || actor.activeRoles.includes(RoleCode.GUARD);
    if (!isAdminOrGuard && invitation.createdByUserId !== actor.userId) {
      throw new ForbiddenException('No tiene acceso al QR de invitaciones de otros residentes');
    }

    const effectiveStatus = computeEffectiveInvitationStatus(invitation);
    const activeToken = invitation.tokens[0] ?? null;
    const canRegenerate =
      (this.isAdmin(actor) || invitation.createdByUserId === actor.userId) &&
      (effectiveStatus === InvitationStatus.ACTIVE || effectiveStatus === InvitationStatus.PENDING);

    return {
      invitationId: invitation.id,
      status: invitation.status as InvitationStatus,
      effectiveStatus,
      type: invitation.type as InvitationType,
      validFrom: invitation.validFrom.toISOString(),
      validUntil: invitation.validUntil.toISOString(),
      maxEntries: invitation.maxEntries,
      entriesCount: invitation.entriesCount,
      hasActiveToken: Boolean(activeToken && activeToken.expiresAt > new Date()),
      tokenExpiresAt: activeToken ? activeToken.expiresAt.toISOString() : null,
      canRegenerate,
      tokenNotice:
        'Por seguridad, el token QR original solo se entrega al crear o regenerar la invitación y nunca se almacena en texto plano.',
    };
  }

  async revoke(id: string, dto: RevokeInvitationDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const now = new Date();
    const updated = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const invitation = await tx.invitation.findFirst({
          where: { id, residentialId },
        });
        if (!invitation) {
          throw new NotFoundException('Invitación no encontrada en este residencial');
        }

        if (!this.isAdmin(actor) && invitation.createdByUserId !== actor.userId) {
          throw new ForbiddenException('Solo puede revocar sus propias invitaciones');
        }

        if (invitation.status === InvitationStatus.REVOKED) {
          throw new BadRequestException('La invitación ya se encuentra revocada');
        }

        await tx.invitationToken.updateMany({
          where: { residentialId, invitationId: id, revokedAt: null },
          data: { revokedAt: now },
        });

        const rev = await tx.invitation.update({
          where: { id_residentialId: { id, residentialId } },
          data: {
            status: InvitationStatus.REVOKED,
            revokedAt: now,
          },
          include: this.invitationInclude,
        });

        await tx.invitationEvent.create({
          data: {
            residentialId,
            invitationId: id,
            eventType: InvitationEventType.REVOKED,
            actorUserId: actor.userId,
            metadata: dto.reason ? { reason: dto.reason.trim() } : Prisma.JsonNull,
          },
        });

        return rev;
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'INVITATION_REVOKED',
      entityType: 'Invitation',
      entityId: id,
      metadata: { reason: dto.reason?.trim() || null },
    });

    return this.mapInvitation(updated);
  }

  async regenerateQr(id: string, actor: RequestUser): Promise<InvitationWithQrResponse> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const { rawToken, tokenHash } = this.qrTokenService.generate();
    const now = new Date();

    const updated = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const invitation = await tx.invitation.findFirst({
          where: { id, residentialId },
        });
        if (!invitation) {
          throw new NotFoundException('Invitación no encontrada en este residencial');
        }

        if (!this.isAdmin(actor) && invitation.createdByUserId !== actor.userId) {
          throw new ForbiddenException('Solo puede regenerar el QR de sus propias invitaciones');
        }

        const effective = computeEffectiveInvitationStatus(invitation);
        if (effective !== InvitationStatus.ACTIVE && effective !== InvitationStatus.PENDING) {
          throw new BadRequestException(
            `No se puede regenerar el QR de una invitación en estado ${effective}`,
          );
        }

        await tx.invitationToken.updateMany({
          where: { residentialId, invitationId: id, revokedAt: null },
          data: { revokedAt: now },
        });

        await tx.invitationToken.create({
          data: {
            residentialId,
            invitationId: id,
            tokenHash,
            expiresAt: invitation.validUntil,
          },
        });

        await tx.invitationEvent.create({
          data: {
            residentialId,
            invitationId: id,
            eventType: InvitationEventType.TOKEN_REGENERATED,
            actorUserId: actor.userId,
          },
        });

        return tx.invitation.findFirstOrThrow({
          where: { id, residentialId },
          include: this.invitationInclude,
        });
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'INVITATION_QR_REGENERATED',
      entityType: 'Invitation',
      entityId: id,
    });

    return {
      invitation: this.mapInvitation(updated),
      qrToken: rawToken,
      tokenExpiresAt: updated.validUntil.toISOString(),
    };
  }

  /**
   * Validación transaccional y atómica de código QR.
   * Utiliza bloqueo exclusivo de fila (`FOR UPDATE OF i`) dentro de PostgreSQL para
   * impedir condiciones de carrera en invitaciones SINGLE_USE y MULTIPLE_USE.
   *
   * Diseñada para reutilizarse desde el módulo futuro `access-control` dentro de la misma transacción.
   */
  async validateQr(
    dto: ValidateQrInvitationDto,
    actor: RequestUser,
  ): Promise<ValidateInvitationResponse> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const tokenHash = this.qrTokenService.hash(dto.token);
    const consume = dto.consume ?? true;
    const now = new Date();

    const outcome = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        return this.validateAndOptionallyConsumeInTx(tx, {
          residentialId,
          tokenHash,
          actorUserId: actor.userId,
          consume,
          now,
        });
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: outcome.valid ? 'INVITATION_VALIDATED' : 'INVITATION_REJECTED',
      entityType: 'Invitation',
      entityId: outcome.invitationId,
      metadata: {
        code: outcome.response.code,
        consumed: outcome.valid && consume,
      },
    });

    return outcome.response;
  }

  async validateAndOptionallyConsumeInTx(
    tx: Prisma.TransactionClient,
    params: {
      residentialId: string;
      tokenHash: string;
      actorUserId: string;
      consume: boolean;
      now: Date;
      preventDuplicateOpenEntry?: boolean;
    },
  ): Promise<ValidateInvitationTxOutcome> {
    const {
      residentialId,
      tokenHash,
      actorUserId,
      consume,
      now,
      preventDuplicateOpenEntry = false,
    } = params;

    // Bloqueo exclusivo de fila sobre `invitations` para serializar validaciones concurrentes
    const lockedRows = await tx.$queryRaw<LockedInvitationTokenRow[]>`
      SELECT
        t.id AS token_id,
        t.token_hash,
        t.expires_at AS token_expires_at,
        t.used_at AS token_used_at,
        t.revoked_at AS token_revoked_at,
        i.id AS invitation_id,
        i.property_id,
        i.visitor_id,
        v.is_active AS visitor_is_active,
        p.is_active AS property_is_active,
        i.status::text AS invitation_status,
        i.type::text AS invitation_type,
        i.valid_from,
        i.valid_until,
        i.max_entries,
        i.entries_count,
        i.revoked_at,
        i.cancelled_at
      FROM invitation_tokens t
      INNER JOIN invitations i
        ON i.id = t.invitation_id
       AND i.residential_id = t.residential_id
      INNER JOIN visitors v
        ON v.id = i.visitor_id
       AND v.residential_id = i.residential_id
      INNER JOIN properties p
        ON p.id = i.property_id
       AND p.residential_id = i.residential_id
      WHERE t.token_hash = ${tokenHash}
        AND t.residential_id = ${residentialId}::uuid
      FOR UPDATE OF i
    `;

    const row = lockedRows[0];
    if (!row || !this.qrTokenService.safeEqualsHash(row.token_hash, tokenHash)) {
      return {
        valid: false,
        invitationId: null,
        propertyId: null,
        visitorId: null,
        response: {
          valid: false,
          code: InvitationValidationCode.INVITATION_NOT_FOUND,
          message: 'Código QR no encontrado o no válido para este residencial',
          validatedAt: now.toISOString(),
        },
      };
    }

    const reject = async (
      code: InvitationValidationCode,
      message: string,
      eventType: InvitationEventType = InvitationEventType.REJECTED,
      flags?: { duplicateOpenEntry?: boolean; inactiveVisitorOrProperty?: boolean },
    ): Promise<ValidateInvitationTxOutcome> => {
      await tx.invitationEvent.create({
        data: {
          residentialId,
          invitationId: row.invitation_id,
          eventType,
          actorUserId,
          metadata: { code },
        },
      });
      return {
        valid: false,
        invitationId: row.invitation_id,
        propertyId: row.property_id,
        visitorId: row.visitor_id,
        ...(flags ?? {}),
        response: {
          valid: false,
          code,
          message,
          validatedAt: now.toISOString(),
        },
      };
    };

    // 1. Revocada o cancelada (o token revocado por regeneración)
    if (
      row.token_revoked_at ||
      row.revoked_at ||
      row.cancelled_at ||
      row.invitation_status === InvitationStatus.REVOKED ||
      row.invitation_status === InvitationStatus.CANCELLED
    ) {
      return reject(
        InvitationValidationCode.INVITATION_REVOKED,
        'La invitación fue revocada o reemplazada por un nuevo código QR',
      );
    }

    // 2. Visitante o vivienda inactivos
    if (row.visitor_is_active === false || row.property_is_active === false) {
      return reject(
        InvitationValidationCode.INVITATION_REVOKED,
        'El visitante o la vivienda asociada ya no se encuentran activos',
        InvitationEventType.REJECTED,
        { inactiveVisitorOrProperty: true },
      );
    }

    // 3. Aún no entra en vigencia
    if (now < row.valid_from) {
      return reject(
        InvitationValidationCode.INVITATION_NOT_YET_VALID,
        'La invitación aún no inicia su periodo de vigencia',
      );
    }

    // 4. Expirada
    if (now > row.valid_until || now > row.token_expires_at || row.invitation_status === InvitationStatus.EXPIRED) {
      if (
        row.invitation_status === InvitationStatus.ACTIVE ||
        row.invitation_status === InvitationStatus.PENDING
      ) {
        await tx.invitation.update({
          where: { id_residentialId: { id: row.invitation_id, residentialId } },
          data: { status: InvitationStatus.EXPIRED },
        });
      }
      return reject(
        InvitationValidationCode.INVITATION_EXPIRED,
        'La invitación ha vencido',
        InvitationEventType.EXPIRED,
      );
    }

    // 5. Uso único ya consumido
    if (
      row.invitation_type === InvitationType.SINGLE_USE &&
      (row.entries_count >= 1 || row.token_used_at || row.invitation_status === InvitationStatus.USED)
    ) {
      return reject(
        InvitationValidationCode.INVITATION_ALREADY_USED,
        'Esta invitación de uso único ya fue utilizada',
      );
    }

    // 6. Uso múltiple con límite alcanzado
    if (
      row.invitation_type === InvitationType.MULTIPLE_USE &&
      (row.entries_count >= row.max_entries || row.invitation_status === InvitationStatus.USED)
    ) {
      if (row.invitation_status !== InvitationStatus.USED) {
        await tx.invitation.update({
          where: { id_residentialId: { id: row.invitation_id, residentialId } },
          data: { status: InvitationStatus.USED },
        });
      }
      return reject(
        InvitationValidationCode.INVITATION_LIMIT_REACHED,
        'La invitación alcanzó el límite máximo de usos permitidos',
      );
    }

    // 7. Prevención de entrada duplicada abierta (para flujos de control de acceso)
    if (preventDuplicateOpenEntry) {
      const openEntry = await tx.accessEvent.findFirst({
        where: {
          residentialId,
          invitationId: row.invitation_id,
          direction: AccessDirection.ENTRY,
          result: AccessEventResult.AUTHORIZED,
          exitEvent: null,
        },
        select: { id: true },
      });
      if (openEntry) {
        return reject(
          InvitationValidationCode.INVITATION_ALREADY_USED,
          'El visitante ya cuenta con una entrada activa pendiente de salida para esta invitación',
          InvitationEventType.REJECTED,
          { duplicateOpenEntry: true },
        );
      }
    }

    // 8. Invitación VÁLIDA -> consumo atómico dentro del bloqueo de fila
    const nextEntriesCount = consume ? row.entries_count + 1 : row.entries_count;
    const exhausted =
      row.invitation_type === InvitationType.SINGLE_USE
        ? nextEntriesCount >= 1
        : nextEntriesCount >= row.max_entries;
    const nextStatus = exhausted ? InvitationStatus.USED : InvitationStatus.ACTIVE;

    if (consume) {
      await tx.invitation.update({
        where: { id_residentialId: { id: row.invitation_id, residentialId } },
        data: {
          entriesCount: nextEntriesCount,
          status: nextStatus,
        },
      });

      if (exhausted) {
        await tx.invitationToken.update({
          where: { id: row.token_id },
          data: { usedAt: now },
        });
      }
    }

    await tx.invitationEvent.create({
      data: {
        residentialId,
        invitationId: row.invitation_id,
        eventType: exhausted && consume ? InvitationEventType.USED : InvitationEventType.VALIDATED,
        actorUserId,
        metadata: {
          entriesCount: nextEntriesCount,
          maxEntries: row.max_entries,
          consumed: consume,
        },
      },
    });

    const fullInvitation = await tx.invitation.findFirstOrThrow({
      where: { id: row.invitation_id, residentialId },
      include: this.invitationInclude,
    });

    return {
      valid: true,
      invitationId: fullInvitation.id,
      propertyId: fullInvitation.propertyId,
      visitorId: fullInvitation.visitorId,
      response: {
        valid: true,
        code: InvitationValidationCode.INVITATION_VALID,
        message: 'Invitación válida y autorizada',
        validatedAt: now.toISOString(),
        invitation: {
          id: fullInvitation.id,
          type: fullInvitation.type as InvitationType,
          status: nextStatus,
          validFrom: fullInvitation.validFrom.toISOString(),
          validUntil: fullInvitation.validUntil.toISOString(),
          entriesCount: nextEntriesCount,
          maxEntries: fullInvitation.maxEntries,
          remainingEntries: Math.max(0, fullInvitation.maxEntries - nextEntriesCount),
          companionsCount: fullInvitation.companionsCount,
          purpose: fullInvitation.purpose,
          notes: fullInvitation.notes,
          visitor: {
            fullName: fullInvitation.visitor.fullName,
            documentType: fullInvitation.visitor.documentType,
            documentLast4: fullInvitation.visitor.documentLast4,
          },
          property: {
            id: fullInvitation.property.id,
            identifier: fullInvitation.property.identifier,
            type: fullInvitation.property.type as PropertyType,
            street: fullInvitation.property.street,
            building: fullInvitation.property.building,
          },
          resident: {
            firstName: fullInvitation.createdBy.user.firstName,
            lastName: fullInvitation.createdBy.user.lastName,
          },
          vehicles: fullInvitation.vehicles.map((v) => ({
            id: v.id,
            licensePlate: v.licensePlate,
            vehicleType: (v.vehicleType as VehicleType) ?? null,
            brand: v.brand,
            model: v.model,
            color: v.color,
          })),
        },
      },
    };
  }

  private isAdmin(actor: RequestUser): boolean {
    return actor.isPlatformAdmin || actor.activeRoles.includes(RoleCode.ADMIN);
  }

  private readonly invitationInclude = {
    visitor: {
      select: {
        id: true,
        fullName: true,
        phone: true,
        documentType: true,
        documentLast4: true,
      },
    },
    property: {
      select: {
        id: true,
        identifier: true,
        type: true,
        street: true,
        building: true,
      },
    },
    createdBy: {
      include: {
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
          },
        },
      },
    },
    vehicles: true,
  } satisfies Prisma.InvitationInclude;

  private mapInvitation(i: {
    id: string;
    residentialId: string;
    propertyId: string;
    visitorId: string;
    createdByUserId: string;
    type: string;
    status: string;
    validFrom: Date;
    validUntil: Date;
    maxEntries: number;
    entriesCount: number;
    companionsCount: number;
    purpose: string | null;
    notes: string | null;
    revokedAt: Date | null;
    cancelledAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    visitor: {
      id: string;
      fullName: string;
      phone: string | null;
      documentType: string | null;
      documentLast4: string | null;
    };
    property: {
      id: string;
      identifier: string;
      type: string;
      street: string | null;
      building: string | null;
    };
    createdBy: {
      user: {
        id: string;
        firstName: string;
        lastName: string;
        email: string;
      };
    };
    vehicles: Array<{
      id: string;
      licensePlate: string;
      vehicleType: string | null;
      brand: string | null;
      model: string | null;
      color: string | null;
    }>;
  }) {
    const effectiveStatus = computeEffectiveInvitationStatus(i);
    return {
      id: i.id,
      residentialId: i.residentialId,
      propertyId: i.propertyId,
      visitorId: i.visitorId,
      createdByUserId: i.createdByUserId,
      type: i.type as InvitationType,
      status: i.status as InvitationStatus,
      effectiveStatus,
      validFrom: i.validFrom.toISOString(),
      validUntil: i.validUntil.toISOString(),
      maxEntries: i.maxEntries,
      entriesCount: i.entriesCount,
      remainingEntries: Math.max(0, i.maxEntries - i.entriesCount),
      companionsCount: i.companionsCount,
      purpose: i.purpose,
      notes: i.notes,
      revokedAt: i.revokedAt ? i.revokedAt.toISOString() : null,
      cancelledAt: i.cancelledAt ? i.cancelledAt.toISOString() : null,
      visitor: i.visitor,
      property: {
        ...i.property,
        type: i.property.type as PropertyType,
      },
      createdBy: i.createdBy.user,
      vehicles: i.vehicles.map((v) => ({
        id: v.id,
        licensePlate: v.licensePlate,
        vehicleType: (v.vehicleType as VehicleType) ?? null,
        brand: v.brand,
        model: v.model,
        color: v.color,
      })),
      createdAt: i.createdAt.toISOString(),
      updatedAt: i.updatedAt.toISOString(),
    };
  }
}

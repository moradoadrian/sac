import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AccessControlSummaryDto,
  AccessDirection,
  AccessEventDto,
  AccessEventResult,
  AccessMethod,
  AccessPointDto,
  AccessPointType,
  InvitationStatus,
  InvitationType,
  InvitationValidationCode,
  MembershipStatus,
  NotificationDto,
  NotificationType,
  PropertyType,
  QrEntryResponse,
  RealtimeAccessEventPayload,
  VehicleType,
} from '@sac/shared-types';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { TenantPolicyService } from '../common/policies/tenant-policy.service';
import { RequestUser } from '../common/interfaces/request-user.interface';
import { InvitationsService } from '../invitations/invitations.service';
import { QrTokenService } from '../invitations/qr-token.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AccessEventsGateway } from './access-events.gateway';
import { normalizeLicensePlate } from '../vehicles/vehicles.service';
import {
  QueryAccessEventsDto,
  QueryAccessPointsDto,
  QueryAdminAccessEventsDto,
  QueryInsideVisitorsDto,
  QueryResidentAccessHistoryDto,
  RegisterExitDto,
  RegisterManualEntryDto,
  RegisterQrEntryDto,
} from './dto/access-control.dto';

interface LockedEntryEventRow {
  id: string;
  residential_id: string;
  direction: string;
  result: string;
  method: string;
  invitation_id: string | null;
  property_id: string | null;
  visitor_id: string | null;
  vehicle_id: string | null;
  license_plate: string | null;
  occurred_at: Date;
}

export function mapValidationCodeToAccessResult(
  code: InvitationValidationCode,
  flags?: { duplicateOpenEntry?: boolean; inactiveVisitorOrProperty?: boolean },
): AccessEventResult {
  if (flags?.duplicateOpenEntry || flags?.inactiveVisitorOrProperty) {
    return AccessEventResult.DENIED;
  }
  switch (code) {
    case InvitationValidationCode.INVITATION_VALID:
      return AccessEventResult.AUTHORIZED;
    case InvitationValidationCode.INVITATION_EXPIRED:
      return AccessEventResult.EXPIRED;
    case InvitationValidationCode.INVITATION_REVOKED:
      return AccessEventResult.REVOKED;
    case InvitationValidationCode.INVITATION_ALREADY_USED:
      return AccessEventResult.ALREADY_USED;
    case InvitationValidationCode.INVITATION_LIMIT_REACHED:
      return AccessEventResult.LIMIT_REACHED;
    case InvitationValidationCode.INVITATION_NOT_FOUND:
    case InvitationValidationCode.INVITATION_NOT_YET_VALID:
    default:
      return AccessEventResult.DENIED;
  }
}

@Injectable()
export class AccessControlService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly invitationsService: InvitationsService,
    private readonly qrTokenService: QrTokenService,
    private readonly auditService: AuditService,
    private readonly tenantPolicy: TenantPolicyService,
    @Optional() private readonly notificationsService?: NotificationsService,
    @Optional() private readonly accessEventsGateway?: AccessEventsGateway,
  ) {}

  // ===========================================================================
  // PUNTOS DE ACCESO (Consulta e inicialización segura de MAIN_GATE)
  // ===========================================================================

  async listAccessPoints(query: QueryAccessPointsDto, actor: RequestUser): Promise<AccessPointDto[]> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const points = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) =>
        tx.accessPoint.findMany({
          where: {
            residentialId,
            ...(query.includeInactive ? {} : { isActive: true }),
          },
          orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
        }),
    );

    return points.map((p) => this.mapAccessPoint(p));
  }

  /**
   * Mecanismo seguro e idempotente de configuración inicial cuando un residencial
   * todavía no cuenta con puntos de acceso configurados.
   */
  async initializeDefaultAccessPoint(actor: RequestUser): Promise<{
    created: boolean;
    accessPoints: AccessPointDto[];
  }> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);

    const outcome = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const existing = await tx.accessPoint.findMany({
          where: { residentialId },
          orderBy: { name: 'asc' },
        });

        if (existing.length > 0) {
          return { created: false as const, point: null, accessPoints: existing };
        }

        const point = await tx.accessPoint.create({
          data: {
            residentialId,
            code: 'MAIN_GATE',
            name: 'Acceso Principal',
            type: AccessPointType.MAIN_GATE,
            isActive: true,
          },
        });
        return { created: true as const, point, accessPoints: [point] };
      },
    );

    if (outcome.created && outcome.point) {
      await this.auditService.log({
        residentialId,
        actorUserId: actor.userId,
        action: 'ACCESS_POINT_INITIALIZED',
        entityType: 'AccessPoint',
        entityId: outcome.point.id,
        metadata: { code: outcome.point.code, name: outcome.point.name, type: outcome.point.type },
      });
    }

    return {
      created: outcome.created,
      accessPoints: outcome.accessPoints.map((p) => this.mapAccessPoint(p)),
    };
  }

  // ===========================================================================
  // FLUJO 1: ENTRADA MEDIANTE QR (Transacción atómica con InvitationsService)
  // ===========================================================================

  async registerQrEntry(dto: RegisterQrEntryDto, actor: RequestUser): Promise<QrEntryResponse> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const tokenHash = this.qrTokenService.hash(dto.token);
    const now = new Date();

    const txOutcome = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const guardUserId = await this.resolveGuardUserId(residentialId, actor, tx);
        await this.assertValidAccessPoint(residentialId, dto.accessPointId, tx);

        const validatedVehicle = dto.vehicleId
          ? await this.assertValidVehicle(residentialId, dto.vehicleId, tx)
          : null;

        const validation = await this.invitationsService.validateAndOptionallyConsumeInTx(tx, {
          residentialId,
          tokenHash,
          actorUserId: actor.userId,
          consume: true,
          now,
          preventDuplicateOpenEntry: true,
        });

        const result = mapValidationCodeToAccessResult(validation.response.code, {
          duplicateOpenEntry: validation.duplicateOpenEntry,
          inactiveVisitorOrProperty: validation.inactiveVisitorOrProperty,
        });

        const invitationPlate = validation.response.invitation?.vehicles?.[0]?.licensePlate ?? null;
        const resolvedPlate = dto.licensePlate
          ? normalizeLicensePlate(dto.licensePlate)
          : validatedVehicle?.licensePlate ?? invitationPlate;

        const metadata: Prisma.InputJsonValue = {
          validationCode: validation.response.code,
          ...(validation.duplicateOpenEntry ? { reason: 'DUPLICATE_OPEN_ENTRY' } : {}),
          ...(validation.inactiveVisitorOrProperty ? { reason: 'INACTIVE_VISITOR_OR_PROPERTY' } : {}),
          ...(validation.response.invitation
            ? {
                invitationType: validation.response.invitation.type,
                entriesCount: validation.response.invitation.entriesCount,
                maxEntries: validation.response.invitation.maxEntries,
                companionsCount: validation.response.invitation.companionsCount,
              }
            : {}),
        };

        const createdEvent = await tx.accessEvent.create({
          data: {
            residentialId,
            accessPointId: dto.accessPointId,
            invitationId: validation.invitationId,
            propertyId: validation.propertyId,
            visitorId: validation.visitorId,
            vehicleId: validatedVehicle?.id ?? null,
            guardUserId,
            direction: AccessDirection.ENTRY,
            method: AccessMethod.QR,
            result,
            licensePlate: resolvedPlate,
            notes: dto.notes?.trim() || null,
            metadata,
            occurredAt: now,
          },
          include: this.accessEventInclude,
        });

        // Persistir notificaciones dentro de la misma transacción solo para entradas autorizadas
        let notifications: NotificationDto[] = [];
        if (validation.valid && this.notificationsService) {
          notifications = await this.notificationsService.createForAccessEventInTx(tx, {
            residentialId,
            propertyId: createdEvent.propertyId,
            propertyIdentifier: createdEvent.property?.identifier ?? null,
            accessEventId: createdEvent.id,
            visitorName: createdEvent.visitor?.fullName ?? null,
            method: AccessMethod.QR,
            type: NotificationType.VISITOR_ARRIVED,
            now,
          });
        }

        return { validation, result, event: createdEvent, notifications };
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: txOutcome.validation.valid ? 'ACCESS_ENTRY_AUTHORIZED' : 'ACCESS_DENIED',
      entityType: 'AccessEvent',
      entityId: txOutcome.event.id,
      metadata: {
        method: AccessMethod.QR,
        result: txOutcome.result,
        validationCode: txOutcome.validation.response.code,
        accessPointId: dto.accessPointId,
        invitationId: txOutcome.validation.invitationId,
        propertyId: txOutcome.validation.propertyId,
        visitorId: txOutcome.validation.visitorId,
      },
    });

    const mappedEvent = this.mapAccessEvent(txOutcome.event);
    const realtimePayload = this.buildRealtimePayload(mappedEvent);

    // Publicación WebSocket exclusivamente POST-COMMIT
    if (txOutcome.validation.valid) {
      await this.accessEventsGateway?.emitAccessEntryAuthorized(realtimePayload);
      await this.notificationsService?.publishPersistedNotifications(txOutcome.notifications);
    } else {
      await this.accessEventsGateway?.emitAccessEntryDenied(realtimePayload);
    }

    return {
      authorized: txOutcome.validation.valid,
      result: txOutcome.result,
      validationCode: txOutcome.validation.response.code,
      message: txOutcome.validation.response.message,
      event: mappedEvent,
      ...(txOutcome.validation.response.invitation
        ? { invitation: txOutcome.validation.response.invitation }
        : {}),
    };
  }

  // ===========================================================================
  // FLUJO 2: SALIDA DE VISITANTE (Atómica, con bloqueo FOR UPDATE + UNIQUE)
  // ===========================================================================

  async registerExit(dto: RegisterExitDto, actor: RequestUser): Promise<AccessEventDto> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const now = new Date();

    let exitTxOutcome: {
      event: Prisma.AccessEventGetPayload<{ include: AccessControlService['accessEventInclude'] }>;
      notifications: NotificationDto[];
    };
    try {
      exitTxOutcome = await this.prisma.runWithTenantContext(
        { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
        async (tx) => {
          const guardUserId = await this.resolveGuardUserId(residentialId, actor, tx);
          await this.assertValidAccessPoint(residentialId, dto.accessPointId, tx);

          const lockedEntries = await tx.$queryRaw<LockedEntryEventRow[]>`
            SELECT
              id,
              residential_id,
              direction::text AS direction,
              result::text AS result,
              method::text AS method,
              invitation_id,
              property_id,
              visitor_id,
              vehicle_id,
              license_plate,
              occurred_at
            FROM access_events
            WHERE id = ${dto.entryEventId}::uuid
              AND residential_id = ${residentialId}::uuid
            FOR UPDATE
          `;

          const entry = lockedEntries[0];
          if (!entry) {
            throw new NotFoundException(
              'El evento de entrada especificado no existe en este residencial',
            );
          }

          if (entry.direction !== AccessDirection.ENTRY) {
            throw new BadRequestException(
              'El evento referenciado no corresponde a un movimiento de entrada',
            );
          }

          if (entry.result !== AccessEventResult.AUTHORIZED) {
            throw new BadRequestException(
              'Solo se puede registrar salida para una entrada previamente autorizada',
            );
          }

          const existingExit = await tx.accessEvent.findFirst({
            where: {
              residentialId,
              relatedEntryEventId: entry.id,
            },
            select: { id: true },
          });
          if (existingExit) {
            throw new ConflictException('Esta entrada ya cuenta con una salida registrada');
          }

          const resolvedPlate = dto.licensePlate
            ? normalizeLicensePlate(dto.licensePlate)
            : entry.license_plate;

          const exitEvent = await tx.accessEvent.create({
            data: {
              residentialId,
              accessPointId: dto.accessPointId,
              relatedEntryEventId: entry.id,
              invitationId: entry.invitation_id,
              propertyId: entry.property_id,
              visitorId: entry.visitor_id,
              vehicleId: entry.vehicle_id,
              guardUserId,
              direction: AccessDirection.EXIT,
              method: entry.method as AccessMethod,
              result: AccessEventResult.AUTHORIZED,
              licensePlate: resolvedPlate,
              notes: dto.notes?.trim() || null,
              metadata: {
                entryOccurredAt: entry.occurred_at.toISOString(),
              },
              occurredAt: now,
            },
            include: this.accessEventInclude,
          });

          const notifications = this.notificationsService
            ? await this.notificationsService.createForAccessEventInTx(tx, {
                residentialId,
                propertyId: exitEvent.propertyId,
                propertyIdentifier: exitEvent.property?.identifier ?? null,
                accessEventId: exitEvent.id,
                visitorName: exitEvent.visitor?.fullName ?? null,
                method: exitEvent.method as AccessMethod,
                type: NotificationType.VISITOR_LEFT,
                now,
              })
            : [];

          return { event: exitEvent, notifications };
        },
      );
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException('Esta entrada ya cuenta con una salida registrada');
      }
      throw err;
    }

    const createdExit = exitTxOutcome.event;

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'ACCESS_EXIT_REGISTERED',
      entityType: 'AccessEvent',
      entityId: createdExit.id,
      metadata: {
        relatedEntryEventId: dto.entryEventId,
        accessPointId: dto.accessPointId,
        visitorId: createdExit.visitorId,
        propertyId: createdExit.propertyId,
        invitationId: createdExit.invitationId,
      },
    });

    const mappedExit = this.mapAccessEvent(createdExit);
    await this.accessEventsGateway?.emitAccessExitRegistered(this.buildRealtimePayload(mappedExit));
    await this.notificationsService?.publishPersistedNotifications(exitTxOutcome.notifications);

    return mappedExit;
  }

  // ===========================================================================
  // FLUJO 3: ACCESO MANUAL JUSTIFICADO (Sin invitaciones QR ficticias)
  // ===========================================================================

  async registerManualEntry(
    dto: RegisterManualEntryDto,
    actor: RequestUser,
  ): Promise<AccessEventDto> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const justification = dto.manualJustification?.trim() ?? '';
    if (justification.length < 5) {
      throw new BadRequestException(
        'El motivo de la autorización manual es obligatorio (mínimo 5 caracteres)',
      );
    }

    if (!dto.visitorId && !dto.newVisitor) {
      throw new BadRequestException(
        'Debe seleccionar un visitante existente o capturar los datos del visitante',
      );
    }
    if (dto.visitorId && dto.newVisitor) {
      throw new BadRequestException(
        'Especifique visitorId o newVisitor, no ambos al mismo tiempo',
      );
    }

    const now = new Date();

    const createdOutcome = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const guardUserId = await this.resolveGuardUserId(residentialId, actor, tx);
        await this.assertValidAccessPoint(residentialId, dto.accessPointId, tx);

        const property = await tx.property.findFirst({
          where: { id: dto.propertyId, residentialId },
        });
        if (!property) {
          throw new NotFoundException('La vivienda destino no pertenece a este residencial');
        }
        if (!property.isActive) {
          throw new BadRequestException(
            'No se puede autorizar un acceso manual a una vivienda inactiva',
          );
        }

        const validatedVehicle = dto.vehicleId
          ? await this.assertValidVehicle(residentialId, dto.vehicleId, tx)
          : null;

        let visitorId = dto.visitorId;

        if (visitorId) {
          const visitor = await tx.visitor.findFirst({
            where: { id: visitorId, residentialId },
          });
          if (!visitor) {
            throw new NotFoundException('El visitante especificado no pertenece a este residencial');
          }
          if (!visitor.isActive) {
            throw new BadRequestException(
              'No se puede autorizar ingreso manual para un visitante inactivo',
            );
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

        // Evitar entrada manual duplicada si el mismo visitante sigue dentro del residencial
        const openVisitorEntry = await tx.accessEvent.findFirst({
          where: {
            residentialId,
            visitorId: visitorId!,
            direction: AccessDirection.ENTRY,
            result: AccessEventResult.AUTHORIZED,
            exitEvent: null,
          },
          select: { id: true },
        });
        if (openVisitorEntry) {
          throw new ConflictException(
            'Este visitante ya cuenta con una entrada activa pendiente de salida en este residencial',
          );
        }

        const resolvedPlate = dto.licensePlate
          ? normalizeLicensePlate(dto.licensePlate)
          : validatedVehicle?.licensePlate ?? null;

        const vehicleMeta: Record<string, string> = {};
        if (dto.vehicleType) vehicleMeta.vehicleType = dto.vehicleType;
        if (dto.vehicleBrand?.trim()) vehicleMeta.vehicleBrand = dto.vehicleBrand.trim();
        if (dto.vehicleModel?.trim()) vehicleMeta.vehicleModel = dto.vehicleModel.trim();
        if (dto.vehicleColor?.trim()) vehicleMeta.vehicleColor = dto.vehicleColor.trim();

        const manualEvent = await tx.accessEvent.create({
          data: {
            residentialId,
            accessPointId: dto.accessPointId,
            invitationId: null, // Nunca crear invitaciones QR ficticias
            propertyId: dto.propertyId,
            visitorId: visitorId!,
            vehicleId: validatedVehicle?.id ?? null,
            guardUserId,
            direction: AccessDirection.ENTRY,
            method: AccessMethod.MANUAL,
            result: AccessEventResult.AUTHORIZED,
            licensePlate: resolvedPlate,
            manualJustification: justification,
            notes: dto.notes?.trim() || null,
            metadata: Object.keys(vehicleMeta).length > 0 ? vehicleMeta : Prisma.JsonNull,
            occurredAt: now,
          },
          include: this.accessEventInclude,
        });

        const notifications = this.notificationsService
          ? await this.notificationsService.createForAccessEventInTx(tx, {
              residentialId,
              propertyId: manualEvent.propertyId,
              propertyIdentifier: manualEvent.property?.identifier ?? null,
              accessEventId: manualEvent.id,
              visitorName: manualEvent.visitor?.fullName ?? null,
              method: AccessMethod.MANUAL,
              type: NotificationType.VISITOR_ARRIVED,
              now,
            })
          : [];

        return { event: manualEvent, notifications };
      },
    );

    const created = createdOutcome.event;

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'ACCESS_MANUAL_AUTHORIZED',
      entityType: 'AccessEvent',
      entityId: created.id,
      metadata: {
        method: AccessMethod.MANUAL,
        accessPointId: dto.accessPointId,
        propertyId: dto.propertyId,
        visitorId: created.visitorId,
        justificationLength: justification.length,
      },
    });

    const mappedManual = this.mapAccessEvent(created);
    await this.accessEventsGateway?.emitAccessEntryAuthorized(
      this.buildRealtimePayload(mappedManual),
    );
    await this.notificationsService?.publishPersistedNotifications(createdOutcome.notifications);

    return mappedManual;
  }

  // ===========================================================================
  // CONSULTAS: RESUMEN, VISITANTES DENTRO, HISTORIAL Y SUPERVISIÓN ADMIN
  // ===========================================================================

  async getGuardSummary(actor: RequestUser): Promise<AccessControlSummaryDto> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    return this.buildSummary(residentialId, actor);
  }

  async getAdminSummary(
    actor: RequestUser,
    requestedResidentialId?: string,
  ): Promise<AccessControlSummaryDto> {
    const targetResidentialId = this.resolveAdminScopeResidentialId(actor, requestedResidentialId);
    return this.buildSummary(targetResidentialId, actor);
  }

  async listVisitorsInside(query: QueryInsideVisitorsDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.AccessEventWhereInput = {
      residentialId,
      direction: AccessDirection.ENTRY,
      result: AccessEventResult.AUTHORIZED,
      exitEvent: null,
    };

    if (query.propertyId) where.propertyId = query.propertyId;
    if (query.accessPointId) where.accessPointId = query.accessPointId;
    if (query.search?.trim()) {
      const term = query.search.trim();
      where.OR = [
        { visitor: { fullName: { contains: term, mode: 'insensitive' } } },
        { property: { identifier: { contains: term, mode: 'insensitive' } } },
        { licensePlate: { contains: term, mode: 'insensitive' } },
      ];
    }

    const [items, total] = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) =>
        Promise.all([
          tx.accessEvent.findMany({
            where,
            include: this.accessEventInclude,
            orderBy: { occurredAt: 'desc' },
            skip,
            take: limit,
          }),
          tx.accessEvent.count({ where }),
        ]),
    );

    return {
      items: items.map((e) => this.mapAccessEvent(e)),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async listEvents(query: QueryAccessEventsDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    return this.queryEvents(residentialId, query, actor);
  }

  async listAdminEvents(query: QueryAdminAccessEventsDto, actor: RequestUser) {
    const targetResidentialId = this.resolveAdminScopeResidentialId(actor, query.residentialId);
    return this.queryEvents(targetResidentialId, query, actor);
  }

  /**
   * Historial de accesos acotado exclusivamente a las viviendas activas del residente.
   * Nunca confía en propertyId enviado por el frontend: valida pertenencia en backend.
   */
  async listResidentAccessHistory(query: QueryResidentAccessHistoryDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const now = new Date();

    const result = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const residentLinks = await tx.propertyResident.findMany({
          where: {
            residentialId,
            userId: actor.userId,
            isActive: true,
            property: { isActive: true },
            AND: [
              { OR: [{ validFrom: null }, { validFrom: { lte: now } }] },
              { OR: [{ validUntil: null }, { validUntil: { gte: now } }] },
            ],
          },
          select: { propertyId: true },
        });

        const authorizedPropertyIds = Array.from(new Set(residentLinks.map((l) => l.propertyId)));

        if (query.propertyId && !authorizedPropertyIds.includes(query.propertyId)) {
          throw new ForbiddenException(
            'No tiene autorización para consultar el historial de accesos de la vivienda solicitada',
          );
        }

        if (authorizedPropertyIds.length === 0) {
          return {
            items: [] as Prisma.AccessEventGetPayload<{ include: AccessControlService['accessEventInclude'] }>[],
            total: 0,
          };
        }

        const where: Prisma.AccessEventWhereInput = {
          residentialId,
          propertyId: query.propertyId ? query.propertyId : { in: authorizedPropertyIds },
          result: AccessEventResult.AUTHORIZED,
        };

        if (query.direction) where.direction = query.direction;
        if (query.method) where.method = query.method;

        if (query.dateFrom || query.dateTo) {
          const occurredAt: Prisma.DateTimeFilter = {};
          if (query.dateFrom) {
            const fromDate = new Date(query.dateFrom);
            if (Number.isNaN(fromDate.getTime())) {
              throw new BadRequestException('El filtro dateFrom no es una fecha válida');
            }
            occurredAt.gte = fromDate;
          }
          if (query.dateTo) {
            const toDate = new Date(query.dateTo);
            if (Number.isNaN(toDate.getTime())) {
              throw new BadRequestException('El filtro dateTo no es una fecha válida');
            }
            occurredAt.lte = toDate;
          }
          where.occurredAt = occurredAt;
        }

        if (query.search?.trim()) {
          const term = query.search.trim();
          where.OR = [
            { visitor: { fullName: { contains: term, mode: 'insensitive' } } },
            { property: { identifier: { contains: term, mode: 'insensitive' } } },
            { licensePlate: { contains: term, mode: 'insensitive' } },
          ];
        }

        const [items, total] = await Promise.all([
          tx.accessEvent.findMany({
            where,
            include: this.accessEventInclude,
            orderBy: { occurredAt: 'desc' },
            skip,
            take: limit,
          }),
          tx.accessEvent.count({ where }),
        ]);

        return { items, total };
      },
    );

    return {
      items: result.items.map((e) => this.mapAccessEvent(e)),
      total: result.total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(result.total / limit)),
    };
  }

  private buildRealtimePayload(event: AccessEventDto): RealtimeAccessEventPayload {
    return {
      eventId: event.id,
      residentialId: event.residentialId,
      propertyId: event.propertyId,
      propertyIdentifier: event.property?.identifier ?? null,
      visitorName: event.visitor?.fullName ?? null,
      accessPointName: event.accessPoint?.name ?? null,
      direction: event.direction,
      method: event.method,
      result: event.result,
      occurredAt: event.occurredAt,
    };
  }

  async findOneEvent(id: string, actor: RequestUser): Promise<AccessEventDto> {
    const isPlatformScope = actor.isPlatformAdmin && !actor.activeResidentialId;
    const targetResidentialId = isPlatformScope
      ? null
      : this.tenantPolicy.resolveRequiredResidentialId(actor);
    const where: Prisma.AccessEventWhereInput = isPlatformScope
      ? { id }
      : { id, residentialId: targetResidentialId! };

    const event = await this.prisma.runWithTenantContext(
      {
        residentialId: targetResidentialId,
        isPlatformAdmin: isPlatformScope,
        actorUserId: actor.userId,
        reason: isPlatformScope ? 'access_control_find_event_platform_scope' : undefined,
      },
      async (tx) =>
        tx.accessEvent.findFirst({
          where,
          include: this.accessEventInclude,
        }),
    );
    if (!event) {
      throw new NotFoundException('Evento de acceso no encontrado en este residencial');
    }

    return this.mapAccessEvent(event);
  }

  // ===========================================================================
  // HELPERS PRIVADOS
  // ===========================================================================

  private resolveAdminScopeResidentialId(
    actor: RequestUser,
    requestedResidentialId?: string,
  ): string | null {
    if (actor.isPlatformAdmin) {
      return requestedResidentialId || actor.activeResidentialId || null;
    }
    // ADMIN nunca puede sobrescribir el residencial vía query param
    const activeId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    if (requestedResidentialId && requestedResidentialId !== activeId) {
      throw new ForbiddenException('No tiene autorización para consultar eventos de otro residencial');
    }
    return activeId;
  }

  private async buildSummary(
    residentialId: string | null,
    actor: RequestUser,
  ): Promise<AccessControlSummaryDto> {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const tenantFilter: Prisma.AccessEventWhereInput = residentialId ? { residentialId } : {};
    const isPlatformScope = residentialId === null;

    const [
      todayEntries,
      todayExits,
      visitorsInside,
      todayDenied,
      todayManualEntries,
      recentEvents,
    ] = await this.prisma.runWithTenantContext(
      {
        residentialId,
        isPlatformAdmin: isPlatformScope,
        actorUserId: actor.userId,
        reason: isPlatformScope ? 'access_control_summary_platform_scope' : undefined,
      },
      async (tx) =>
        Promise.all([
          tx.accessEvent.count({
            where: {
              ...tenantFilter,
              direction: AccessDirection.ENTRY,
              result: AccessEventResult.AUTHORIZED,
              occurredAt: { gte: startOfToday },
            },
          }),
          tx.accessEvent.count({
            where: {
              ...tenantFilter,
              direction: AccessDirection.EXIT,
              result: AccessEventResult.AUTHORIZED,
              occurredAt: { gte: startOfToday },
            },
          }),
          tx.accessEvent.count({
            where: {
              ...tenantFilter,
              direction: AccessDirection.ENTRY,
              result: AccessEventResult.AUTHORIZED,
              exitEvent: null,
            },
          }),
          tx.accessEvent.count({
            where: {
              ...tenantFilter,
              result: { not: AccessEventResult.AUTHORIZED },
              occurredAt: { gte: startOfToday },
            },
          }),
          tx.accessEvent.count({
            where: {
              ...tenantFilter,
              direction: AccessDirection.ENTRY,
              method: AccessMethod.MANUAL,
              result: AccessEventResult.AUTHORIZED,
              occurredAt: { gte: startOfToday },
            },
          }),
          tx.accessEvent.findMany({
            where: tenantFilter,
            include: this.accessEventInclude,
            orderBy: { occurredAt: 'desc' },
            take: 10,
          }),
        ]),
    );

    return {
      scope: residentialId ? 'residential' : 'platform',
      residentialId,
      todayEntries,
      todayExits,
      visitorsInside,
      todayDenied,
      todayManualEntries,
      recentEvents: recentEvents.map((e) => this.mapAccessEvent(e)),
    };
  }

  private async queryEvents(
    residentialId: string | null,
    query: QueryAccessEventsDto,
    actor: RequestUser,
  ) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.AccessEventWhereInput = residentialId ? { residentialId } : {};

    if (query.direction) where.direction = query.direction;
    if (query.method) where.method = query.method;
    if (query.result) where.result = query.result;
    if (query.propertyId) where.propertyId = query.propertyId;
    if (query.visitorId) where.visitorId = query.visitorId;
    if (query.accessPointId) where.accessPointId = query.accessPointId;

    if (query.dateFrom || query.dateTo) {
      const occurredAt: Prisma.DateTimeFilter = {};
      if (query.dateFrom) {
        const fromDate = new Date(query.dateFrom);
        if (Number.isNaN(fromDate.getTime())) {
          throw new BadRequestException('El filtro dateFrom no es una fecha válida');
        }
        occurredAt.gte = fromDate;
      }
      if (query.dateTo) {
        const toDate = new Date(query.dateTo);
        if (Number.isNaN(toDate.getTime())) {
          throw new BadRequestException('El filtro dateTo no es una fecha válida');
        }
        occurredAt.lte = toDate;
      }
      where.occurredAt = occurredAt;
    }

    if (query.search?.trim()) {
      const term = query.search.trim();
      where.OR = [
        { visitor: { fullName: { contains: term, mode: 'insensitive' } } },
        { property: { identifier: { contains: term, mode: 'insensitive' } } },
        { licensePlate: { contains: term, mode: 'insensitive' } },
        { manualJustification: { contains: term, mode: 'insensitive' } },
        { notes: { contains: term, mode: 'insensitive' } },
      ];
    }

    const isPlatformScope = residentialId === null;
    const [items, total] = await this.prisma.runWithTenantContext(
      {
        residentialId,
        isPlatformAdmin: isPlatformScope,
        actorUserId: actor.userId,
        reason: isPlatformScope ? 'access_control_query_events_platform_scope' : undefined,
      },
      async (tx) =>
        Promise.all([
          tx.accessEvent.findMany({
            where,
            include: this.accessEventInclude,
            orderBy: { occurredAt: 'desc' },
            skip,
            take: limit,
          }),
          tx.accessEvent.count({ where }),
        ]),
    );

    return {
      items: items.map((e) => this.mapAccessEvent(e)),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  private async resolveGuardUserId(
    residentialId: string,
    actor: RequestUser,
    tx: Prisma.TransactionClient,
  ): Promise<string | null> {
    const member = await tx.residentialMember.findUnique({
      where: { residentialId_userId: { residentialId, userId: actor.userId } },
      select: { userId: true, status: true },
    });

    if (actor.isPlatformAdmin) {
      return member && member.status === MembershipStatus.ACTIVE ? member.userId : null;
    }

    if (!member || member.status !== MembershipStatus.ACTIVE) {
      throw new ForbiddenException(
        'El guardia debe contar con una membresía activa en el residencial seleccionado',
      );
    }
    return member.userId;
  }

  private async assertValidAccessPoint(
    residentialId: string,
    accessPointId: string,
    tx: Prisma.TransactionClient,
  ) {
    const point = await tx.accessPoint.findFirst({
      where: { id: accessPointId, residentialId },
    });
    if (!point) {
      throw new NotFoundException('El punto de acceso especificado no pertenece a este residencial');
    }
    if (!point.isActive) {
      throw new BadRequestException('El punto de acceso seleccionado se encuentra inactivo');
    }
    return point;
  }

  private async assertValidVehicle(
    residentialId: string,
    vehicleId: string,
    tx: Prisma.TransactionClient,
  ) {
    const vehicle = await tx.vehicle.findFirst({
      where: { id: vehicleId, residentialId },
    });
    if (!vehicle) {
      throw new NotFoundException('El vehículo especificado no pertenece a este residencial');
    }
    if (!vehicle.isActive) {
      throw new BadRequestException('El vehículo especificado se encuentra inactivo');
    }
    return vehicle;
  }

  private mapAccessPoint(p: {
    id: string;
    residentialId: string;
    code: string;
    name: string;
    description: string | null;
    type: string;
    isActive: boolean;
    config: Prisma.JsonValue | null;
    createdAt: Date;
    updatedAt: Date;
  }): AccessPointDto {
    return {
      id: p.id,
      residentialId: p.residentialId,
      code: p.code,
      name: p.name,
      description: p.description,
      type: p.type as AccessPointType,
      isActive: p.isActive,
      config: (p.config as Record<string, unknown> | null) ?? null,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    };
  }

  private readonly accessEventInclude = {
    residential: { select: { id: true, name: true } },
    accessPoint: { select: { id: true, code: true, name: true, type: true } },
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
    vehicle: {
      select: {
        id: true,
        licensePlate: true,
        vehicleType: true,
        brand: true,
        model: true,
        color: true,
      },
    },
    invitation: {
      select: {
        id: true,
        type: true,
        status: true,
        entriesCount: true,
        maxEntries: true,
        companionsCount: true,
        purpose: true,
      },
    },
    guardMember: {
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
    exitEvent: {
      select: { id: true },
    },
  } satisfies Prisma.AccessEventInclude;

  private mapAccessEvent(
    e: Prisma.AccessEventGetPayload<{ include: AccessControlService['accessEventInclude'] }>,
  ): AccessEventDto {
    const direction = e.direction as AccessDirection;
    return {
      id: e.id,
      residentialId: e.residentialId,
      residentialName: e.residential?.name,
      accessPointId: e.accessPointId,
      accessDeviceId: e.accessDeviceId,
      invitationId: e.invitationId,
      propertyId: e.propertyId,
      visitorId: e.visitorId,
      vehicleId: e.vehicleId,
      guardUserId: e.guardUserId,
      relatedEntryEventId: e.relatedEntryEventId,
      exitEventId: e.exitEvent?.id ?? null,
      hasExit: Boolean(e.exitEvent?.id),
      direction,
      eventType: direction,
      method: e.method as AccessMethod,
      result: e.result as AccessEventResult,
      licensePlate: e.licensePlate,
      manualJustification: e.manualJustification,
      notes: e.notes,
      metadata: (e.metadata as Record<string, unknown> | null) ?? null,
      occurredAt: e.occurredAt.toISOString(),
      createdAt: e.createdAt.toISOString(),
      accessPoint: e.accessPoint
        ? {
            id: e.accessPoint.id,
            code: e.accessPoint.code,
            name: e.accessPoint.name,
            type: e.accessPoint.type as AccessPointType,
          }
        : undefined,
      visitor: e.visitor ?? null,
      property: e.property
        ? {
            ...e.property,
            type: e.property.type as PropertyType,
          }
        : null,
      vehicle: e.vehicle
        ? {
            ...e.vehicle,
            vehicleType: e.vehicle.vehicleType as VehicleType,
          }
        : null,
      invitation: e.invitation
        ? {
            ...e.invitation,
            type: e.invitation.type as InvitationType,
            status: e.invitation.status as InvitationStatus,
          }
        : null,
      guard: e.guardMember?.user ?? null,
    };
  }
}

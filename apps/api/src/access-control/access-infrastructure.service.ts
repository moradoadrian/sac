import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AccessDeviceDto,
  AccessDeviceStatus,
  AccessDeviceType,
  AccessPointDto,
  AccessPointType,
} from '@sac/shared-types';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { TenantPolicyService } from '../common/policies/tenant-policy.service';
import { RequestUser } from '../common/interfaces/request-user.interface';
import { QueryAccessPointsDto } from './dto/access-control.dto';
import {
  CreateAccessDeviceDto,
  CreateAccessPointDto,
  QueryAccessDevicesDto,
  ReassignAccessDeviceDto,
  ToggleAccessDeviceStatusDto,
  ToggleAccessPointStatusDto,
  UpdateAccessDeviceDto,
  UpdateAccessPointDto,
} from './dto/access-infrastructure.dto';

const FORBIDDEN_CONFIG_KEY_PATTERN =
  /(password|secret|token|apikey|api_key|credential|private_?key|authorization|cookie)/i;

export function generateAccessPointCode(input: string): string {
  const normalized = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return normalized.length >= 2 ? normalized : `GATE_${Date.now().toString(36).toUpperCase()}`;
}

export function sanitizeAdminConfig(
  config: Record<string, unknown> | null | undefined,
): Prisma.InputJsonValue | typeof Prisma.JsonNull | undefined {
  if (config === undefined) return undefined;
  if (config === null) return Prisma.JsonNull;

  const inspectKeys = (obj: Record<string, unknown>): void => {
    for (const [key, value] of Object.entries(obj)) {
      if (FORBIDDEN_CONFIG_KEY_PATTERN.test(key)) {
        throw new BadRequestException(
          `La clave '${key}' no está permitida en la configuración administrativa (no almacene secretos ni credenciales)`,
        );
      }
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        inspectKeys(value as Record<string, unknown>);
      }
    }
  };

  inspectKeys(config);
  return config as Prisma.InputJsonValue;
}

@Injectable()
export class AccessInfrastructureService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly tenantPolicy: TenantPolicyService,
  ) {}

  // ===========================================================================
  // PUNTOS DE ACCESO
  // ===========================================================================

  async listAccessPoints(
    query: QueryAccessPointsDto,
    actor: RequestUser,
  ): Promise<AccessPointDto[]> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);

    const where: Prisma.AccessPointWhereInput = { residentialId };
    if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    } else if (!query.includeInactive) {
      where.isActive = true;
    }
    if (query.type) {
      where.type = query.type;
    }
    if (query.search?.trim()) {
      const term = query.search.trim();
      where.OR = [
        { name: { contains: term, mode: 'insensitive' } },
        { code: { contains: term, mode: 'insensitive' } },
        { description: { contains: term, mode: 'insensitive' } },
      ];
    }

    const points = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) =>
        tx.accessPoint.findMany({
          where,
          include: {
            _count: {
              select: {
                devices: true,
                accessEvents: true,
              },
            },
            devices: {
              where: { isActive: true },
              select: { id: true },
            },
          },
          orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
        }),
    );

    return points.map((p) => ({
      ...this.mapAccessPoint(p),
      devicesCount: p._count.devices,
      activeDevicesCount: p.devices.length,
      eventsCount: p._count.accessEvents,
    }));
  }

  async findOneAccessPoint(id: string, actor: RequestUser): Promise<AccessPointDto> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);

    const point = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) =>
        tx.accessPoint.findFirst({
          where: { id, residentialId },
          include: {
            _count: {
              select: {
                devices: true,
                accessEvents: true,
              },
            },
            devices: {
              orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
              select: {
                id: true,
                name: true,
                serialNumber: true,
                deviceType: true,
                operationalStatus: true,
                isActive: true,
                lastSeenAt: true,
              },
            },
          },
        }),
    );

    if (!point) {
      throw new NotFoundException('Punto de acceso no encontrado en este residencial');
    }

    return {
      ...this.mapAccessPoint(point),
      devicesCount: point._count.devices,
      activeDevicesCount: point.devices.filter((d) => d.isActive).length,
      eventsCount: point._count.accessEvents,
      devices: point.devices.map((d) => ({
        id: d.id,
        name: d.name,
        serialNumber: d.serialNumber,
        deviceType: d.deviceType as AccessDeviceType,
        operationalStatus: d.operationalStatus as AccessDeviceStatus,
        isActive: d.isActive,
        lastSeenAt: d.lastSeenAt ? d.lastSeenAt.toISOString() : null,
      })),
    };
  }

  async listDevicesByAccessPoint(id: string, actor: RequestUser): Promise<AccessDeviceDto[]> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const devices = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const point = await tx.accessPoint.findFirst({
          where: { id, residentialId },
          select: { id: true },
        });
        if (!point) {
          throw new NotFoundException('Punto de acceso no encontrado en este residencial');
        }

        return tx.accessDevice.findMany({
          where: { residentialId, accessPointId: id },
          include: this.deviceInclude,
          orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
        });
      },
    );

    return devices.map((d) => this.mapAccessDevice(d));
  }

  async createAccessPoint(dto: CreateAccessPointDto, actor: RequestUser): Promise<AccessPointDto> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const name = dto.name.trim();
    const code = dto.code?.trim().toUpperCase() || generateAccessPointCode(name);
    const safeConfig = sanitizeAdminConfig(dto.config);

    const created = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const [dupName, dupCode] = await Promise.all([
          tx.accessPoint.findFirst({
            where: { residentialId, name: { equals: name, mode: 'insensitive' } },
            select: { id: true },
          }),
          tx.accessPoint.findFirst({
            where: { residentialId, code: { equals: code, mode: 'insensitive' } },
            select: { id: true },
          }),
        ]);

        if (dupName) {
          throw new ConflictException(
            `Ya existe un punto de acceso con el nombre '${name}' en este residencial`,
          );
        }
        if (dupCode) {
          throw new ConflictException(
            `Ya existe un punto de acceso con el código '${code}' en este residencial`,
          );
        }

        return tx.accessPoint.create({
          data: {
            residentialId,
            code,
            name,
            description: dto.description?.trim() || null,
            type: dto.type,
            isActive: true,
            ...(safeConfig !== undefined ? { config: safeConfig } : {}),
          },
          include: {
            _count: { select: { devices: true, accessEvents: true } },
          },
        });
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'ACCESS_POINT_CREATED',
      entityType: 'AccessPoint',
      entityId: created.id,
      metadata: { code: created.code, name: created.name, type: created.type },
    });

    return {
      ...this.mapAccessPoint(created),
      devicesCount: created._count.devices,
      activeDevicesCount: 0,
      eventsCount: created._count.accessEvents,
    };
  }

  async updateAccessPoint(
    id: string,
    dto: UpdateAccessPointDto,
    actor: RequestUser,
  ): Promise<AccessPointDto> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const nextName = dto.name?.trim();
    const nextCode = dto.code?.trim().toUpperCase();
    const safeConfig = sanitizeAdminConfig(dto.config);

    const updated = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const existing = await tx.accessPoint.findFirst({
          where: { id, residentialId },
        });
        if (!existing) {
          throw new NotFoundException('Punto de acceso no encontrado en este residencial');
        }

        if (nextName && nextName.toLowerCase() !== existing.name.toLowerCase()) {
          const dupName = await tx.accessPoint.findFirst({
            where: {
              residentialId,
              id: { not: id },
              name: { equals: nextName, mode: 'insensitive' },
            },
            select: { id: true },
          });
          if (dupName) {
            throw new ConflictException(
              `Ya existe otro punto de acceso con el nombre '${nextName}' en este residencial`,
            );
          }
        }

        if (nextCode && nextCode.toLowerCase() !== existing.code.toLowerCase()) {
          const dupCode = await tx.accessPoint.findFirst({
            where: {
              residentialId,
              id: { not: id },
              code: { equals: nextCode, mode: 'insensitive' },
            },
            select: { id: true },
          });
          if (dupCode) {
            throw new ConflictException(
              `Ya existe otro punto de acceso con el código '${nextCode}' en este residencial`,
            );
          }
        }

        return tx.accessPoint.update({
          where: { id_residentialId: { id, residentialId } },
          data: {
            ...(nextName !== undefined ? { name: nextName } : {}),
            ...(nextCode !== undefined ? { code: nextCode } : {}),
            ...(dto.type !== undefined ? { type: dto.type } : {}),
            ...(dto.description !== undefined ? { description: dto.description || null } : {}),
            ...(safeConfig !== undefined ? { config: safeConfig } : {}),
          },
          include: {
            _count: { select: { devices: true, accessEvents: true } },
            devices: { where: { isActive: true }, select: { id: true } },
          },
        });
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'ACCESS_POINT_UPDATED',
      entityType: 'AccessPoint',
      entityId: updated.id,
      metadata: {
        code: updated.code,
        name: updated.name,
        type: updated.type,
      },
    });

    return {
      ...this.mapAccessPoint(updated),
      devicesCount: updated._count.devices,
      activeDevicesCount: updated.devices.length,
      eventsCount: updated._count.accessEvents,
    };
  }

  async toggleAccessPointStatus(
    id: string,
    dto: ToggleAccessPointStatusDto,
    actor: RequestUser,
  ): Promise<AccessPointDto> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const updated = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const existing = await tx.accessPoint.findFirst({
          where: { id, residentialId },
        });
        if (!existing) {
          throw new NotFoundException('Punto de acceso no encontrado en este residencial');
        }

        return tx.accessPoint.update({
          where: { id_residentialId: { id, residentialId } },
          data: { isActive: dto.isActive },
          include: {
            _count: { select: { devices: true, accessEvents: true } },
            devices: { where: { isActive: true }, select: { id: true } },
          },
        });
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: dto.isActive ? 'ACCESS_POINT_UPDATED' : 'ACCESS_POINT_DEACTIVATED',
      entityType: 'AccessPoint',
      entityId: updated.id,
      metadata: {
        code: updated.code,
        name: updated.name,
        isActive: updated.isActive,
      },
    });

    return {
      ...this.mapAccessPoint(updated),
      devicesCount: updated._count.devices,
      activeDevicesCount: updated.devices.length,
      eventsCount: updated._count.accessEvents,
    };
  }

  /**
   * Preserva siempre la integridad histórica: impide eliminación física cuando
   * existen eventos históricos o dispositivos asociados, aplicando baja lógica segura.
   */
  async removeAccessPoint(id: string, actor: RequestUser): Promise<AccessPointDto> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const existing = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) =>
        tx.accessPoint.findFirst({
          where: { id, residentialId },
          include: {
            _count: { select: { devices: true, accessEvents: true } },
          },
        }),
    );
    if (!existing) {
      throw new NotFoundException('Punto de acceso no encontrado en este residencial');
    }

    if (existing._count.accessEvents > 0) {
      throw new ConflictException(
        'No se puede eliminar físicamente un punto de acceso con eventos históricos registrados; desactívelo para conservar la trazabilidad',
      );
    }

    if (existing._count.devices > 0) {
      throw new ConflictException(
        'No se puede eliminar un punto de acceso que tiene dispositivos asociados; reasigne o desactive sus dispositivos primero',
      );
    }

    return this.toggleAccessPointStatus(id, { isActive: false }, actor);
  }

  // ===========================================================================
  // DISPOSITIVOS DE ACCESO
  // ===========================================================================

  async listAccessDevices(query: QueryAccessDevicesDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.AccessDeviceWhereInput = { residentialId };
    if (query.accessPointId) where.accessPointId = query.accessPointId;
    if (query.deviceType) where.deviceType = query.deviceType;
    if (query.operationalStatus) where.operationalStatus = query.operationalStatus;
    if (query.isActive !== undefined) where.isActive = query.isActive;

    if (query.search?.trim()) {
      const term = query.search.trim();
      where.OR = [
        { name: { contains: term, mode: 'insensitive' } },
        { serialNumber: { contains: term, mode: 'insensitive' } },
        { accessPoint: { name: { contains: term, mode: 'insensitive' } } },
      ];
    }

    const [items, total] = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) =>
        Promise.all([
          tx.accessDevice.findMany({
            where,
            include: this.deviceInclude,
            orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
            skip,
            take: limit,
          }),
          tx.accessDevice.count({ where }),
        ]),
    );

    return {
      items: items.map((d) => this.mapAccessDevice(d)),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async findOneAccessDevice(id: string, actor: RequestUser): Promise<AccessDeviceDto> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const device = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) =>
        tx.accessDevice.findFirst({
          where: { id, residentialId },
          include: this.deviceInclude,
        }),
    );
    if (!device) {
      throw new NotFoundException('Dispositivo de acceso no encontrado en este residencial');
    }
    return this.mapAccessDevice(device);
  }

  async createAccessDevice(
    dto: CreateAccessDeviceDto,
    actor: RequestUser,
  ): Promise<AccessDeviceDto> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const name = dto.name.trim();
    const serialNumber = dto.serialNumber?.trim().toUpperCase() || null;
    const safeConfig = sanitizeAdminConfig(dto.config);

    const created = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        // Validar que el punto de acceso exista y esté activo en este residencial
        const point = await tx.accessPoint.findFirst({
          where: { id: dto.accessPointId, residentialId },
        });
        if (!point) {
          throw new NotFoundException(
            'El punto de acceso seleccionado no pertenece a este residencial',
          );
        }
        if (!point.isActive) {
          throw new BadRequestException(
            'No se puede registrar un dispositivo en un punto de acceso inactivo',
          );
        }

        const dupName = await tx.accessDevice.findFirst({
          where: { residentialId, name: { equals: name, mode: 'insensitive' } },
          select: { id: true },
        });
        if (dupName) {
          throw new ConflictException(
            `Ya existe un dispositivo con el nombre '${name}' en este residencial`,
          );
        }

        if (serialNumber) {
          const dupSerial = await tx.accessDevice.findFirst({
            where: { residentialId, serialNumber: { equals: serialNumber, mode: 'insensitive' } },
            select: { id: true },
          });
          if (dupSerial) {
            throw new ConflictException(
              `Ya existe un dispositivo registrado con el identificador '${serialNumber}' en este residencial`,
            );
          }
        }

        return tx.accessDevice.create({
          data: {
            residentialId,
            accessPointId: dto.accessPointId,
            name,
            serialNumber,
            deviceType: dto.deviceType,
            operationalStatus: dto.operationalStatus ?? AccessDeviceStatus.OFFLINE,
            isActive: true,
            ...(safeConfig !== undefined ? { config: safeConfig } : {}),
          },
          include: this.deviceInclude,
        });
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'ACCESS_DEVICE_CREATED',
      entityType: 'AccessDevice',
      entityId: created.id,
      metadata: {
        name: created.name,
        deviceType: created.deviceType,
        accessPointId: created.accessPointId,
        serialNumber: created.serialNumber,
      },
    });

    return this.mapAccessDevice(created);
  }

  async updateAccessDevice(
    id: string,
    dto: UpdateAccessDeviceDto,
    actor: RequestUser,
  ): Promise<AccessDeviceDto> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const nextName = dto.name?.trim();
    const nextSerial =
      dto.serialNumber !== undefined
        ? dto.serialNumber
          ? dto.serialNumber.trim().toUpperCase()
          : null
        : undefined;
    const safeConfig = sanitizeAdminConfig(dto.config);

    let nextLastSeenAt: Date | null | undefined;
    if (dto.lastSeenAt !== undefined) {
      if (dto.lastSeenAt === null) {
        nextLastSeenAt = null;
      } else {
        const parsed = new Date(dto.lastSeenAt);
        if (Number.isNaN(parsed.getTime())) {
          throw new BadRequestException('La fecha lastSeenAt es inválida');
        }
        nextLastSeenAt = parsed;
      }
    }

    const updated = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const existing = await tx.accessDevice.findFirst({
          where: { id, residentialId },
        });
        if (!existing) {
          throw new NotFoundException('Dispositivo de acceso no encontrado en este residencial');
        }

        if (nextName && nextName.toLowerCase() !== existing.name.toLowerCase()) {
          const dupName = await tx.accessDevice.findFirst({
            where: {
              residentialId,
              id: { not: id },
              name: { equals: nextName, mode: 'insensitive' },
            },
            select: { id: true },
          });
          if (dupName) {
            throw new ConflictException(
              `Ya existe otro dispositivo con el nombre '${nextName}' en este residencial`,
            );
          }
        }

        if (
          nextSerial &&
          (!existing.serialNumber || nextSerial.toLowerCase() !== existing.serialNumber.toLowerCase())
        ) {
          const dupSerial = await tx.accessDevice.findFirst({
            where: {
              residentialId,
              id: { not: id },
              serialNumber: { equals: nextSerial, mode: 'insensitive' },
            },
            select: { id: true },
          });
          if (dupSerial) {
            throw new ConflictException(
              `Ya existe otro dispositivo con el identificador '${nextSerial}' en este residencial`,
            );
          }
        }

        return tx.accessDevice.update({
          where: { id_residentialId: { id, residentialId } },
          data: {
            ...(nextName !== undefined ? { name: nextName } : {}),
            ...(nextSerial !== undefined ? { serialNumber: nextSerial } : {}),
            ...(dto.deviceType !== undefined ? { deviceType: dto.deviceType } : {}),
            ...(dto.operationalStatus !== undefined ? { operationalStatus: dto.operationalStatus } : {}),
            ...(nextLastSeenAt !== undefined ? { lastSeenAt: nextLastSeenAt } : {}),
            ...(safeConfig !== undefined ? { config: safeConfig } : {}),
          },
          include: this.deviceInclude,
        });
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'ACCESS_DEVICE_UPDATED',
      entityType: 'AccessDevice',
      entityId: updated.id,
      metadata: {
        name: updated.name,
        deviceType: updated.deviceType,
        operationalStatus: updated.operationalStatus,
      },
    });

    return this.mapAccessDevice(updated);
  }

  async reassignAccessDevice(
    id: string,
    dto: ReassignAccessDeviceDto,
    actor: RequestUser,
  ): Promise<AccessDeviceDto> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const { previousAccessPointId, updated } = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const existing = await tx.accessDevice.findFirst({
          where: { id, residentialId },
        });
        if (!existing) {
          throw new NotFoundException('Dispositivo de acceso no encontrado en este residencial');
        }

        const targetPoint = await tx.accessPoint.findFirst({
          where: { id: dto.accessPointId, residentialId },
        });
        if (!targetPoint) {
          throw new NotFoundException(
            'El punto de acceso destino no pertenece a este residencial',
          );
        }
        if (!targetPoint.isActive) {
          throw new BadRequestException(
            'No se puede reasignar un dispositivo hacia un punto de acceso inactivo',
          );
        }

        if (existing.accessPointId === dto.accessPointId) {
          throw new BadRequestException(
            'El dispositivo ya se encuentra asignado a este punto de acceso',
          );
        }

        const saved = await tx.accessDevice.update({
          where: { id_residentialId: { id, residentialId } },
          data: { accessPointId: dto.accessPointId },
          include: this.deviceInclude,
        });
        return { previousAccessPointId: existing.accessPointId, updated: saved };
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'ACCESS_DEVICE_REASSIGNED',
      entityType: 'AccessDevice',
      entityId: updated.id,
      metadata: {
        name: updated.name,
        previousAccessPointId,
        newAccessPointId: dto.accessPointId,
      },
    });

    return this.mapAccessDevice(updated);
  }

  async toggleAccessDeviceStatus(
    id: string,
    dto: ToggleAccessDeviceStatusDto,
    actor: RequestUser,
  ): Promise<AccessDeviceDto> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const updated = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const existing = await tx.accessDevice.findFirst({
          where: { id, residentialId },
          include: { accessPoint: { select: { isActive: true } } },
        });
        if (!existing) {
          throw new NotFoundException('Dispositivo de acceso no encontrado en este residencial');
        }

        if (dto.isActive && !existing.accessPoint.isActive) {
          throw new BadRequestException(
            'No se puede reactivar el dispositivo mientras su punto de acceso asociado permanezca inactivo',
          );
        }

        const nextOperationalStatus = dto.isActive
          ? existing.operationalStatus === AccessDeviceStatus.INACTIVE
            ? AccessDeviceStatus.OFFLINE
            : existing.operationalStatus
          : AccessDeviceStatus.INACTIVE;

        return tx.accessDevice.update({
          where: { id_residentialId: { id, residentialId } },
          data: {
            isActive: dto.isActive,
            operationalStatus: nextOperationalStatus,
          },
          include: this.deviceInclude,
        });
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: dto.isActive ? 'ACCESS_DEVICE_UPDATED' : 'ACCESS_DEVICE_DEACTIVATED',
      entityType: 'AccessDevice',
      entityId: updated.id,
      metadata: {
        name: updated.name,
        isActive: updated.isActive,
        operationalStatus: updated.operationalStatus,
      },
    });

    return this.mapAccessDevice(updated);
  }

  async removeAccessDevice(id: string, actor: RequestUser): Promise<AccessDeviceDto> {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const existing = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) =>
        tx.accessDevice.findFirst({
          where: { id, residentialId },
          include: { _count: { select: { accessEvents: true } } },
        }),
    );
    if (!existing) {
      throw new NotFoundException('Dispositivo de acceso no encontrado en este residencial');
    }

    if (existing._count.accessEvents > 0) {
      throw new ConflictException(
        'No se puede eliminar físicamente un dispositivo con eventos históricos asociados; desactívelo para conservar la trazabilidad',
      );
    }

    return this.toggleAccessDeviceStatus(id, { isActive: false }, actor);
  }

  // ===========================================================================
  // MAPPERS
  // ===========================================================================

  private readonly deviceInclude = {
    accessPoint: {
      select: {
        id: true,
        code: true,
        name: true,
        type: true,
        isActive: true,
      },
    },
    _count: {
      select: {
        accessEvents: true,
      },
    },
  } satisfies Prisma.AccessDeviceInclude;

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

  private mapAccessDevice(
    d: Prisma.AccessDeviceGetPayload<{ include: AccessInfrastructureService['deviceInclude'] }>,
  ): AccessDeviceDto {
    return {
      id: d.id,
      residentialId: d.residentialId,
      accessPointId: d.accessPointId,
      name: d.name,
      serialNumber: d.serialNumber,
      deviceType: d.deviceType as AccessDeviceType,
      operationalStatus: d.operationalStatus as AccessDeviceStatus,
      isActive: d.isActive,
      lastSeenAt: d.lastSeenAt ? d.lastSeenAt.toISOString() : null,
      config: (d.config as Record<string, unknown> | null) ?? null,
      eventsCount: d._count.accessEvents,
      accessPoint: d.accessPoint
        ? {
            id: d.accessPoint.id,
            code: d.accessPoint.code,
            name: d.accessPoint.name,
            type: d.accessPoint.type as AccessPointType,
            isActive: d.accessPoint.isActive,
          }
        : undefined,
      createdAt: d.createdAt.toISOString(),
      updatedAt: d.updatedAt.toISOString(),
    };
  }
}

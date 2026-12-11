import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { RoleCode, VehicleType } from '@sac/shared-types';
import { PrismaService } from '../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { TenantPolicyService } from '../common/policies/tenant-policy.service';
import { RequestUser } from '../common/interfaces/request-user.interface';
import { CreateVehicleDto, QueryVehiclesDto, UpdateVehicleDto } from './dto/vehicles.dto';

export function normalizeLicensePlate(plate: string): string {
  return plate.trim().toUpperCase().replace(/\s+/g, '');
}

@Injectable()
export class VehiclesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly tenantPolicy: TenantPolicyService,
  ) {}

  async create(dto: CreateVehicleDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const isAdmin = this.isAdmin(actor);

    // 3. Normalizar placa y validar unicidad dentro del residencial
    const normalizedPlate = normalizeLicensePlate(dto.licensePlate);
    if (normalizedPlate.length < 4 || normalizedPlate.length > 20) {
      throw new BadRequestException('La placa normalizada debe tener entre 4 y 20 caracteres');
    }

    const created = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        // 1. Verificar que la vivienda pertenece al residencial activo
        const property = await tx.property.findFirst({
          where: { id: dto.propertyId, residentialId },
        });
        if (!property) {
          throw new NotFoundException('La vivienda especificada no pertenece a este residencial');
        }
        if (!property.isActive) {
          throw new BadRequestException('No se pueden registrar vehículos en una vivienda inactiva');
        }

        // 2. Resolver y validar propietario (residente) según rol del actor
        let ownerUserId = dto.ownerUserId;
        if (!isAdmin) {
          if (ownerUserId && ownerUserId !== actor.userId) {
            throw new ForbiddenException(
              'Un residente solo puede registrar vehículos a su propio nombre',
            );
          }
          ownerUserId = actor.userId;

          const actorResidentLink = await tx.propertyResident.findFirst({
            where: { residentialId, propertyId: dto.propertyId, userId: actor.userId, isActive: true },
          });
          if (!actorResidentLink) {
            throw new ForbiddenException(
              'Solo puede registrar vehículos en viviendas donde usted es residente activo',
            );
          }
        } else {
          if (!ownerUserId) {
            throw new BadRequestException('Debe especificar el residente propietario (ownerUserId)');
          }

          const ownerResidentLink = await tx.propertyResident.findFirst({
            where: { residentialId, propertyId: dto.propertyId, userId: ownerUserId, isActive: true },
          });
          if (!ownerResidentLink) {
            throw new BadRequestException(
              'El usuario indicado debe ser residente activo de la vivienda seleccionada',
            );
          }
        }

        const duplicate = await tx.vehicle.findFirst({
          where: {
            residentialId,
            licensePlate: { equals: normalizedPlate, mode: 'insensitive' },
          },
        });
        if (duplicate) {
          throw new ConflictException(
            `Ya existe un vehículo registrado con la placa '${normalizedPlate}' en este residencial`,
          );
        }

        return tx.vehicle.create({
          data: {
            residentialId,
            propertyId: dto.propertyId,
            ownerUserId,
            licensePlate: normalizedPlate,
            vehicleType: dto.vehicleType ?? VehicleType.CAR,
            brand: dto.brand?.trim() || null,
            model: dto.model?.trim() || null,
            color: dto.color?.trim() || null,
            year: dto.year ?? null,
            isActive: true,
          },
          include: this.vehicleInclude,
        });
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'VEHICLE_CREATED',
      entityType: 'Vehicle',
      entityId: created.id,
      metadata: {
        propertyId: created.propertyId,
        ownerUserId: created.ownerUserId,
        licensePlate: created.licensePlate,
        vehicleType: created.vehicleType,
      },
    });

    return this.mapVehicle(created);
  }

  async findAll(query: QueryVehiclesDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.VehicleWhereInput = { residentialId };
    const isAdminOrGuard = this.isAdmin(actor) || actor.activeRoles.includes(RoleCode.GUARD);

    if (query.vehicleType) {
      where.vehicleType = query.vehicleType;
    }
    if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    }
    if (query.search?.trim()) {
      const term = query.search.trim();
      const plateTerm = normalizeLicensePlate(term);
      where.OR = [
        { licensePlate: { contains: plateTerm, mode: 'insensitive' } },
        { brand: { contains: term, mode: 'insensitive' } },
        { model: { contains: term, mode: 'insensitive' } },
        { property: { identifier: { contains: term, mode: 'insensitive' } } },
        { ownerMember: { user: { firstName: { contains: term, mode: 'insensitive' } } } },
        { ownerMember: { user: { lastName: { contains: term, mode: 'insensitive' } } } },
        { ownerMember: { user: { email: { contains: term, mode: 'insensitive' } } } },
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
              throw new ForbiddenException('No tiene acceso a los vehículos de esta vivienda');
            }
          }
          where.propertyId = query.propertyId;
        }

        return Promise.all([
          tx.vehicle.findMany({
            where,
            include: this.vehicleInclude,
            orderBy: [{ isActive: 'desc' }, { licensePlate: 'asc' }],
            skip,
            take: limit,
          }),
          tx.vehicle.count({ where }),
        ]);
      },
    );

    return {
      items: items.map((v) => this.mapVehicle(v)),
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

        const isAdminOrGuard = this.isAdmin(actor) || actor.activeRoles.includes(RoleCode.GUARD);
        if (!isAdminOrGuard) {
          const residentLink = await tx.propertyResident.findFirst({
            where: { residentialId, propertyId, userId: actor.userId, isActive: true },
          });
          if (!residentLink) {
            throw new ForbiddenException('No pertenece a la vivienda solicitada');
          }
        }

        return tx.vehicle.findMany({
          where: { residentialId, propertyId },
          include: this.vehicleInclude,
          orderBy: [{ isActive: 'desc' }, { licensePlate: 'asc' }],
        });
      },
    );

    return items.map((v) => this.mapVehicle(v));
  }

  async findOne(id: string, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);

    const vehicle = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const found = await tx.vehicle.findFirst({
          where: { id, residentialId },
          include: this.vehicleInclude,
        });
        if (!found) {
          throw new NotFoundException('Vehículo no encontrado en este residencial');
        }

        const isAdminOrGuard = this.isAdmin(actor) || actor.activeRoles.includes(RoleCode.GUARD);
        if (!isAdminOrGuard) {
          await this.assertResidentOwnsProperty(actor, residentialId, found.propertyId, tx);
        }
        return found;
      },
    );

    return this.mapVehicle(vehicle);
  }

  async update(id: string, dto: UpdateVehicleDto, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);
    const isAdmin = this.isAdmin(actor);

    const updated = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const existing = await tx.vehicle.findFirst({
          where: { id, residentialId },
        });
        if (!existing) {
          throw new NotFoundException('Vehículo no encontrado en este residencial');
        }

        if (!isAdmin) {
          await this.assertResidentOwnsProperty(actor, residentialId, existing.propertyId, tx);
          if (dto.ownerUserId && dto.ownerUserId !== existing.ownerUserId) {
            throw new ForbiddenException('No está autorizado para reasignar el propietario del vehículo');
          }
        }

        const targetPropertyId = dto.propertyId ?? existing.propertyId;
        const targetOwnerUserId = dto.ownerUserId ?? existing.ownerUserId;

        if (dto.propertyId && dto.propertyId !== existing.propertyId) {
          const targetProperty = await tx.property.findFirst({
            where: { id: dto.propertyId, residentialId },
          });
          if (!targetProperty) {
            throw new NotFoundException('La vivienda destino no pertenece a este residencial');
          }
          if (!isAdmin) {
            await this.assertResidentOwnsProperty(actor, residentialId, dto.propertyId, tx);
          }
        }

        if (
          targetPropertyId &&
          (dto.propertyId !== undefined || dto.ownerUserId !== undefined)
        ) {
          const residentLink = await tx.propertyResident.findFirst({
            where: {
              residentialId,
              propertyId: targetPropertyId,
              userId: targetOwnerUserId,
              isActive: true,
            },
          });
          if (!residentLink) {
            throw new BadRequestException(
              'El residente propietario debe estar activo en la vivienda asignada',
            );
          }
        }

        let nextPlate: string | undefined;
        if (dto.licensePlate !== undefined) {
          nextPlate = normalizeLicensePlate(dto.licensePlate);
          if (nextPlate !== existing.licensePlate) {
            const duplicate = await tx.vehicle.findFirst({
              where: {
                residentialId,
                id: { not: id },
                licensePlate: { equals: nextPlate, mode: 'insensitive' },
              },
            });
            if (duplicate) {
              throw new ConflictException(
                `Ya existe otro vehículo registrado con la placa '${nextPlate}' en este residencial`,
              );
            }
          }
        }

        return tx.vehicle.update({
          where: { id_residentialId: { id, residentialId } },
          data: {
            propertyId: dto.propertyId,
            ownerUserId: isAdmin ? dto.ownerUserId : undefined,
            licensePlate: nextPlate,
            vehicleType: dto.vehicleType,
            brand: dto.brand !== undefined ? dto.brand.trim() || null : undefined,
            model: dto.model !== undefined ? dto.model.trim() || null : undefined,
            color: dto.color !== undefined ? dto.color.trim() || null : undefined,
            year: dto.year,
          },
          include: this.vehicleInclude,
        });
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: 'VEHICLE_UPDATED',
      entityType: 'Vehicle',
      entityId: id,
      metadata: { updatedFields: Object.keys(dto) },
    });

    return this.mapVehicle(updated);
  }

  async toggleStatus(id: string, isActive: boolean, actor: RequestUser) {
    const residentialId = this.tenantPolicy.resolveRequiredResidentialId(actor);

    const { existing, updated } = await this.prisma.runWithTenantContext(
      { residentialId, isPlatformAdmin: false, actorUserId: actor.userId },
      async (tx) => {
        const found = await tx.vehicle.findFirst({
          where: { id, residentialId },
        });
        if (!found) {
          throw new NotFoundException('Vehículo no encontrado en este residencial');
        }

        if (!this.isAdmin(actor)) {
          await this.assertResidentOwnsProperty(actor, residentialId, found.propertyId, tx);
        }

        const saved = await tx.vehicle.update({
          where: { id_residentialId: { id, residentialId } },
          data: { isActive },
          include: this.vehicleInclude,
        });
        return { existing: found, updated: saved };
      },
    );

    await this.auditService.log({
      residentialId,
      actorUserId: actor.userId,
      action: isActive ? 'VEHICLE_ACTIVATED' : 'VEHICLE_DEACTIVATED',
      entityType: 'Vehicle',
      entityId: id,
      metadata: { licensePlate: existing.licensePlate, isActive },
    });

    return this.mapVehicle(updated);
  }

  async softDelete(id: string, actor: RequestUser) {
    const vehicle = await this.toggleStatus(id, false, actor);
    return {
      message: 'Vehículo desactivado mediante baja lógica (historial preservado)',
      vehicle,
    };
  }

  private isAdmin(actor: RequestUser): boolean {
    return actor.isPlatformAdmin || actor.activeRoles.includes(RoleCode.ADMIN);
  }

  private async assertResidentOwnsProperty(
    actor: RequestUser,
    residentialId: string,
    propertyId: string | null,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    if (!propertyId) {
      throw new ForbiddenException('No tiene permisos sobre este vehículo');
    }
    const link = await tx.propertyResident.findFirst({
      where: { residentialId, propertyId, userId: actor.userId, isActive: true },
    });
    if (!link) {
      throw new ForbiddenException(
        'Solo puede consultar o gestionar vehículos de sus propias viviendas',
      );
    }
  }

  private readonly vehicleInclude = {
    property: { select: { id: true, identifier: true, type: true } },
    ownerMember: {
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
  };

  private mapVehicle(v: {
    id: string;
    residentialId: string;
    propertyId: string | null;
    ownerUserId: string;
    licensePlate: string;
    vehicleType: string;
    brand: string | null;
    model: string | null;
    color: string | null;
    year: number | null;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
    property: { id: string; identifier: string; type: string } | null;
    ownerMember: {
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
      id: v.id,
      residentialId: v.residentialId,
      propertyId: v.propertyId,
      ownerUserId: v.ownerUserId,
      licensePlate: v.licensePlate,
      vehicleType: v.vehicleType as VehicleType,
      brand: v.brand,
      model: v.model,
      color: v.color,
      year: v.year,
      isActive: v.isActive,
      property: v.property,
      owner: v.ownerMember.user,
      createdAt: v.createdAt.toISOString(),
      updatedAt: v.updatedAt.toISOString(),
    };
  }
}

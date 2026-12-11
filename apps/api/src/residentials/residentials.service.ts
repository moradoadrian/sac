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
import { TenantPolicyService } from '../common/policies/tenant-policy.service';
import { RequestUser } from '../common/interfaces/request-user.interface';
import {
  CreateResidentialDto,
  QueryResidentialsDto,
  UpdateResidentialDto,
} from './dto/residentials.dto';

export function slugifyResidentialName(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
}

@Injectable()
export class ResidentialsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwordService: PasswordService,
    private readonly auditService: AuditService,
    private readonly tenantPolicy: TenantPolicyService,
  ) {}

  async create(dto: CreateResidentialDto, actor: RequestUser) {
    const normalizedName = dto.name.trim();
    const duplicateName = await this.prisma.residential.findFirst({
      where: { name: { equals: normalizedName, mode: 'insensitive' } },
      select: { id: true },
    });
    if (duplicateName) {
      throw new ConflictException(`Ya existe un residencial registrado con el nombre '${normalizedName}'`);
    }

    const baseSlug = dto.slug ? slugifyResidentialName(dto.slug) : slugifyResidentialName(normalizedName);
    if (!baseSlug) {
      throw new BadRequestException('No se pudo generar un slug válido a partir del nombre');
    }

    const slug = await this.generateUniqueSlug(baseSlug, Boolean(dto.slug));

    const adminRole = dto.initialAdmin
      ? await this.prisma.role.findFirst({ where: { code: RoleCode.ADMIN, isSystem: true } })
      : null;
    if (dto.initialAdmin && !adminRole) {
      throw new BadRequestException(
        'El rol de sistema ADMIN no existe en la base de datos. Ejecute el seed RBAC primero.',
      );
    }

    let initialAdminPasswordHash: string | null = null;
    if (dto.initialAdmin?.password) {
      initialAdminPasswordHash = await this.passwordService.hash(dto.initialAdmin.password);
    }

    const result = await this.prisma.runWithTenantContext(
      {
        residentialId: null,
        isPlatformAdmin: true,
        actorUserId: actor.userId,
        reason: 'residential_create_with_initial_admin',
      },
      async (tx) => {
        const residential = await tx.residential.create({
          data: {
            name: dto.name.trim(),
            slug,
            address: dto.address?.trim() || null,
            city: dto.city?.trim() || null,
            state: dto.state?.trim() || null,
            country: dto.country?.trim() || 'MX',
            postalCode: dto.postalCode?.trim() || null,
            timezone: dto.timezone?.trim() || 'America/Mexico_City',
            contactEmail: dto.contactEmail?.trim().toLowerCase() || null,
            contactPhone: dto.contactPhone?.trim() || null,
            isActive: true,
          },
          include: {
            _count: { select: { properties: true, members: true } },
          },
        });

        if (dto.initialAdmin && adminRole) {
          const adminEmail = dto.initialAdmin.email.trim().toLowerCase();
          let adminUser = await tx.user.findUnique({ where: { email: adminEmail } });

          if (!adminUser) {
            if (!initialAdminPasswordHash) {
              throw new BadRequestException(
                'Debe proporcionar una contraseña para crear el usuario administrador inicial',
              );
            }
            adminUser = await tx.user.create({
              data: {
                email: adminEmail,
                passwordHash: initialAdminPasswordHash,
                firstName: dto.initialAdmin.firstName.trim(),
                lastName: dto.initialAdmin.lastName.trim(),
                phone: dto.initialAdmin.phone?.trim() || null,
                isActive: true,
              },
            });
          }

          const membership = await tx.residentialMember.create({
            data: {
              residentialId: residential.id,
              userId: adminUser.id,
              status: MembershipStatus.ACTIVE,
            },
          });

          await tx.memberRole.create({
            data: {
              residentialId: residential.id,
              memberId: membership.id,
              roleId: adminRole.id,
            },
          });
        }

        return residential;
      },
    );

    await this.auditService.log({
      residentialId: result.id,
      actorUserId: actor.userId,
      action: 'RESIDENTIAL_CREATED',
      entityType: 'Residential',
      entityId: result.id,
      metadata: {
        name: result.name,
        slug: result.slug,
        hasInitialAdmin: Boolean(dto.initialAdmin),
      },
    });

    return result;
  }

  async findAll(query: QueryResidentialsDto, actor: RequestUser) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.ResidentialWhereInput = {};
    if (!actor.isPlatformAdmin) {
      where.id = { in: actor.allowedResidentialIds };
    }
    if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    }
    if (query.city?.trim()) {
      where.city = { contains: query.city.trim(), mode: 'insensitive' };
    }
    if (query.search?.trim()) {
      const term = query.search.trim();
      where.OR = [
        { name: { contains: term, mode: 'insensitive' } },
        { slug: { contains: term, mode: 'insensitive' } },
        { city: { contains: term, mode: 'insensitive' } },
      ];
    }

    const [items, total] = await this.prisma.$transaction([
      this.prisma.residential.findMany({
        where,
        include: {
          _count: { select: { properties: true, members: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.residential.count({ where }),
    ]);

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async findOne(id: string, actor: RequestUser) {
    this.tenantPolicy.assertCanAccessResidential(actor, id);

    const residential = await this.prisma.residential.findUnique({
      where: { id },
      include: {
        _count: { select: { properties: true, members: true } },
      },
    });

    if (!residential) {
      throw new NotFoundException('Residencial no encontrado');
    }
    return residential;
  }

  async update(id: string, dto: UpdateResidentialDto, actor: RequestUser) {
    this.tenantPolicy.assertCanModifyResidential(actor, id);

    const existing = await this.prisma.residential.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Residencial no encontrado');
    }

    if (dto.name && dto.name.trim().toLowerCase() !== existing.name.toLowerCase()) {
      const duplicateName = await this.prisma.residential.findFirst({
        where: {
          id: { not: id },
          name: { equals: dto.name.trim(), mode: 'insensitive' },
        },
        select: { id: true },
      });
      if (duplicateName) {
        throw new ConflictException(
          `Ya existe otro residencial registrado con el nombre '${dto.name.trim()}'`,
        );
      }
    }

    const updated = await this.prisma.residential.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        address: dto.address !== undefined ? dto.address.trim() || null : undefined,
        city: dto.city !== undefined ? dto.city.trim() || null : undefined,
        state: dto.state !== undefined ? dto.state.trim() || null : undefined,
        country: dto.country !== undefined ? dto.country.trim() || null : undefined,
        postalCode: dto.postalCode !== undefined ? dto.postalCode.trim() || null : undefined,
        timezone: dto.timezone?.trim(),
        contactEmail:
          dto.contactEmail !== undefined ? dto.contactEmail.trim().toLowerCase() || null : undefined,
        contactPhone:
          dto.contactPhone !== undefined ? dto.contactPhone.trim() || null : undefined,
      },
      include: {
        _count: { select: { properties: true, members: true } },
      },
    });

    await this.auditService.log({
      residentialId: id,
      actorUserId: actor.userId,
      action: 'RESIDENTIAL_UPDATED',
      entityType: 'Residential',
      entityId: id,
      metadata: { updatedFields: Object.keys(dto) },
    });

    return updated;
  }

  async toggleStatus(id: string, isActive: boolean, actor: RequestUser) {
    const existing = await this.prisma.residential.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Residencial no encontrado');
    }

    const updated = await this.prisma.residential.update({
      where: { id },
      data: { isActive },
      include: {
        _count: { select: { properties: true, members: true } },
      },
    });

    await this.auditService.log({
      residentialId: id,
      actorUserId: actor.userId,
      action: isActive ? 'RESIDENTIAL_ACTIVATED' : 'RESIDENTIAL_DEACTIVATED',
      entityType: 'Residential',
      entityId: id,
      metadata: { isActive },
    });

    return updated;
  }

  /**
   * Baja lógica segura: nunca elimina físicamente un residencial para preservar
   * trazabilidad histórica (viviendas, residentes, accesos y auditoría).
   */
  async softDelete(id: string, actor: RequestUser) {
    const updated = await this.toggleStatus(id, false, actor);
    return {
      message: 'Residencial desactivado mediante baja lógica (historial preservado)',
      residential: updated,
    };
  }

  private async generateUniqueSlug(baseSlug: string, strictCustomSlug: boolean): Promise<string> {
    const existing = await this.prisma.residential.findUnique({ where: { slug: baseSlug } });
    if (!existing) return baseSlug;

    if (strictCustomSlug) {
      throw new ConflictException(`El slug '${baseSlug}' ya se encuentra en uso`);
    }

    for (let i = 2; i <= 50; i++) {
      const candidate = `${baseSlug}-${i}`;
      const found = await this.prisma.residential.findUnique({ where: { slug: candidate } });
      if (!found) return candidate;
    }

    return `${baseSlug}-${Date.now().toString(36)}`;
  }
}

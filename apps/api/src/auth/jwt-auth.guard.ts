import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { MembershipStatus, PermissionCode, RoleCode } from '@sac/shared-types';
import { IS_PUBLIC_KEY } from '../common/decorators/auth.decorators';
import { PrismaService } from '../common/prisma/prisma.service';
import { RequestUser } from '../common/interfaces/request-user.interface';

export interface AccessTokenPayload {
  sub: string;
  sid: string;
  rid: string | null;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') {
      return true;
    }

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const req = context.switchToHttp().getRequest<Request & { user?: RequestUser }>();
    const token = this.extractToken(req);
    if (!token) {
      throw new UnauthorizedException('Sesión no iniciada o expirada');
    }

    req.user = await this.authenticateAccessToken(token);
    return true;
  }

  /**
   * Valida firma JWT, sesión activa no revocada en PostgreSQL y membresías/permisos.
   * Reutilizado tanto por HTTP (JwtAuthGuard) como por el handshake WebSocket (/realtime).
   */
  async authenticateAccessToken(token: string): Promise<RequestUser> {
    let payload: AccessTokenPayload;
    try {
      payload = await this.jwtService.verifyAsync<AccessTokenPayload>(token, {
        secret: this.configService.get<string>('JWT_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Token de acceso inválido o expirado');
    }

    const session = await this.prisma.refreshSession.findFirst({
      where: {
        id: payload.sid,
        userId: payload.sub,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
    });

    if (!session) {
      throw new UnauthorizedException('La sesión ha sido revocada o expiró');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: {
        platformAdmin: true,
        memberships: {
          where: {
            status: MembershipStatus.ACTIVE,
            residential: { isActive: true },
          },
          include: {
            residential: true,
            memberRoles: {
              include: {
                role: {
                  include: {
                    rolePermissions: {
                      include: { permission: true },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException('Usuario inactivo o no encontrado');
    }

    const isPlatformAdmin = Boolean(user.platformAdmin?.isActive);
    const allowedResidentialIds = user.memberships.map((m) => m.residentialId);

    // El residencial activo SIEMPRE se valida contra DB y membresías activas (o platform admin)
    let activeResidentialId: string | null = session.activeResidentialId ?? payload.rid ?? null;

    if (activeResidentialId) {
      if (isPlatformAdmin) {
        const resExists = await this.prisma.residential.findFirst({
          where: { id: activeResidentialId, isActive: true },
          select: { id: true },
        });
        if (!resExists) {
          activeResidentialId = null;
        }
      } else if (!allowedResidentialIds.includes(activeResidentialId)) {
        activeResidentialId = allowedResidentialIds[0] ?? null;
      }
    } else if (!isPlatformAdmin && allowedResidentialIds.length > 0) {
      activeResidentialId = allowedResidentialIds[0];
    }

    const activeMembership = user.memberships.find(
      (m) => m.residentialId === activeResidentialId,
    );

    const activeRoles = new Set<RoleCode>();
    const activePermissions = new Set<PermissionCode>();

    if (isPlatformAdmin) {
      activeRoles.add(RoleCode.SUPERADMIN);
      Object.values(PermissionCode).forEach((p) => activePermissions.add(p));
    }

    if (activeMembership) {
      for (const mr of activeMembership.memberRoles) {
        activeRoles.add(mr.role.code as RoleCode);
        for (const rp of mr.role.rolePermissions) {
          activePermissions.add(rp.permission.code as PermissionCode);
        }
      }
    }

    return {
      userId: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      sessionId: session.id,
      isPlatformAdmin,
      activeResidentialId,
      activeRoles: Array.from(activeRoles),
      activePermissions: Array.from(activePermissions),
      allowedResidentialIds,
    };
  }

  private extractToken(req: Request): string | null {
    if (req.cookies?.sac_access_token) {
      return req.cookies.sac_access_token;
    }
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      return authHeader.slice(7);
    }
    return null;
  }
}

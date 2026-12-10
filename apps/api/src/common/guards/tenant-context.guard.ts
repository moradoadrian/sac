import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import {
  ALLOW_TENANT_SWITCH_BODY_KEY,
  IS_PUBLIC_KEY,
  REQUIRE_TENANT_KEY,
} from '../decorators/auth.decorators';
import { RequestUser } from '../interfaces/request-user.interface';

@Injectable()
export class TenantContextGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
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
    const user = req.user;
    if (!user) {
      return true;
    }

    // Defensa contra manipulación de tenant desde el cliente (header, query o body).
    // El backend NUNCA confía en un residential_id enviado por el frontend para cambiar de tenant.
    const claimedHeader = req.headers['x-residential-id'];
    if (typeof claimedHeader === 'string' && claimedHeader.trim().length > 0) {
      if (!user.activeResidentialId || claimedHeader.trim() !== user.activeResidentialId) {
        throw new ForbiddenException(
          'El residencial solicitado no coincide con el contexto autenticado de la sesión',
        );
      }
    }

    const allowSwitchBody = this.reflector.getAllAndOverride<boolean>(
      ALLOW_TENANT_SWITCH_BODY_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!user.isPlatformAdmin && !allowSwitchBody) {
      const queryRid = typeof req.query?.residentialId === 'string' ? req.query.residentialId.trim() : '';
      const bodyRid =
        req.body && typeof req.body === 'object' && typeof req.body.residentialId === 'string'
          ? req.body.residentialId.trim()
          : '';

      if (queryRid && queryRid !== user.activeResidentialId) {
        throw new ForbiddenException(
          'No puede consultar recursos de un residencial distinto al activo en sesión',
        );
      }
      if (bodyRid && bodyRid !== user.activeResidentialId) {
        throw new ForbiddenException(
          'No puede operar sobre un residencial distinto al activo en sesión',
        );
      }
    }

    const requiresTenant = this.reflector.getAllAndOverride<boolean>(REQUIRE_TENANT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiresTenant) {
      return true;
    }

    if (!user.activeResidentialId) {
      throw new BadRequestException(
        'Debe seleccionar un residencial activo para realizar esta operación',
      );
    }

    if (!user.isPlatformAdmin && !user.allowedResidentialIds.includes(user.activeResidentialId)) {
      throw new ForbiddenException('No cuenta con membresía activa en el residencial seleccionado');
    }

    return true;
  }
}

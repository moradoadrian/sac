import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { RoleCode } from '@sac/shared-types';
import { RequestUser } from '../interfaces/request-user.interface';

/**
 * Políticas centralizadas de autorización multi-tenant y RBAC.
 * Se utilizan en servicios para reforzar los guards globales con reglas de dominio.
 */
@Injectable()
export class TenantPolicyService {
  resolveRequiredResidentialId(actor: RequestUser, requestedResidentialId?: string | null): string {
    if (actor.isPlatformAdmin) {
      const target = requestedResidentialId ?? actor.activeResidentialId;
      if (!target) {
        throw new BadRequestException('Debe especificar o seleccionar un residencial activo');
      }
      return target;
    }

    if (!actor.activeResidentialId) {
      throw new BadRequestException(
        'Debe tener un residencial activo para realizar esta operación',
      );
    }

    if (requestedResidentialId && requestedResidentialId !== actor.activeResidentialId) {
      throw new ForbiddenException(
        'No está autorizado para operar sobre otro residencial fuera de su sesión activa',
      );
    }

    if (!actor.allowedResidentialIds.includes(actor.activeResidentialId)) {
      throw new ForbiddenException('No cuenta con membresía activa en el residencial actual');
    }

    return actor.activeResidentialId;
  }

  assertCanAccessResidential(actor: RequestUser, targetResidentialId: string): void {
    if (actor.isPlatformAdmin) return;
    if (!actor.allowedResidentialIds.includes(targetResidentialId)) {
      throw new ForbiddenException('No tiene acceso al residencial solicitado');
    }
  }

  assertCanModifyResidential(actor: RequestUser, targetResidentialId: string): void {
    if (actor.isPlatformAdmin) return;
    if (actor.activeResidentialId !== targetResidentialId) {
      throw new ForbiddenException('Solo puede modificar su residencial activo');
    }
  }

  assertAssignableTenantRoles(roles: RoleCode[]): void {
    if (!roles || roles.length === 0) {
      throw new BadRequestException('Debe asignar al menos un rol en el residencial');
    }
    if (roles.includes(RoleCode.SUPERADMIN)) {
      throw new ForbiddenException(
        'El perfil SUPERADMIN se administra a nivel de plataforma, no como rol de residencial',
      );
    }
  }

  assertCanToggleGlobalUserStatus(
    actor: RequestUser,
    targetUserId: string,
    targetUserResidentialIds: string[],
    targetIsPlatformAdmin: boolean,
  ): void {
    if (targetUserId === actor.userId) {
      throw new BadRequestException('No puede cambiar el estado global de su propia cuenta');
    }

    if (actor.isPlatformAdmin) return;

    if (targetIsPlatformAdmin) {
      throw new ForbiddenException('No puede modificar el estado de un SUPERADMIN');
    }

    const belongsElsewhere = targetUserResidentialIds.some(
      (rid) => rid !== actor.activeResidentialId,
    );
    if (belongsElsewhere) {
      throw new ForbiddenException(
        'El usuario pertenece a otros residenciales. Desactive únicamente su membresía en este residencial.',
      );
    }
  }
}

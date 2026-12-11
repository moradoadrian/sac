import { BadRequestException, Injectable } from '@nestjs/common';
import {
  AccessDirection,
  AccessEventResult,
  DashboardMetrics,
  InvitationStatus,
} from '@sac/shared-types';
import { PrismaService } from '../common/prisma/prisma.service';
import { RequestUser } from '../common/interfaces/request-user.interface';

const ACTION_LABELS: Record<string, string> = {
  AUTH_LOGIN_SUCCESS: 'Inicio de sesión',
  AUTH_LOGOUT: 'Cierre de sesión',
  AUTH_SWITCH_RESIDENTIAL: 'Cambio de residencial activo',
  RESIDENTIAL_CREATED: 'Nuevo residencial registrado',
  RESIDENTIAL_UPDATED: 'Residencial actualizado',
  RESIDENTIAL_ACTIVATED: 'Residencial activado',
  RESIDENTIAL_DEACTIVATED: 'Residencial desactivado',
  USER_CREATED: 'Usuario creado',
  USER_UPDATED: 'Usuario actualizado',
  USER_ACTIVATED: 'Usuario activado',
  USER_DEACTIVATED: 'Usuario desactivado',
  MEMBERSHIP_UPSERTED: 'Membresía y roles actualizados',
  PROPERTY_CREATED: 'Vivienda registrada',
  PROPERTY_UPDATED: 'Vivienda actualizada',
  PROPERTY_ACTIVATED: 'Vivienda activada',
  PROPERTY_DEACTIVATED: 'Vivienda desactivada',
  PROPERTY_RESIDENT_CREATED: 'Residente asociado a vivienda',
  PROPERTY_RESIDENT_UPDATED: 'Permisos de residente actualizados',
  PROPERTY_RESIDENT_ACTIVATED: 'Residente reactivado en vivienda',
  PROPERTY_RESIDENT_DEACTIVATED: 'Residente desactivado en vivienda',
  PROPERTY_RESIDENT_REMOVED: 'Residente desvinculado de vivienda',
  AUTHORIZED_CONTACT_CREATED: 'Contacto autorizado registrado',
  AUTHORIZED_CONTACT_UPDATED: 'Contacto autorizado actualizado',
  AUTHORIZED_CONTACT_ACTIVATED: 'Contacto autorizado activado',
  AUTHORIZED_CONTACT_DEACTIVATED: 'Contacto autorizado desactivado',
  VEHICLE_CREATED: 'Vehículo registrado',
  VEHICLE_UPDATED: 'Vehículo actualizado',
  VEHICLE_ACTIVATED: 'Vehículo activado',
  VEHICLE_DEACTIVATED: 'Vehículo desactivado',
  VISITOR_CREATED: 'Visitante registrado',
  VISITOR_UPDATED: 'Visitante actualizado',
  INVITATION_CREATED: 'Invitación QR generada',
  INVITATION_REVOKED: 'Invitación QR revocada',
  INVITATION_QR_REGENERATED: 'Código QR regenerado',
  INVITATION_VALIDATED: 'Código QR validado en caseta',
  INVITATION_REJECTED: 'Intento de validación QR rechazado',
  ACCESS_ENTRY_AUTHORIZED: 'Entrada autorizada en caseta',
  ACCESS_EXIT_REGISTERED: 'Salida registrada en caseta',
  ACCESS_MANUAL_AUTHORIZED: 'Acceso manual autorizado en caseta',
  ACCESS_DENIED: 'Acceso rechazado en caseta',
  ACCESS_POINT_INITIALIZED: 'Punto de acceso principal inicializado',
  ACCESS_POINT_CREATED: 'Punto de acceso creado',
  ACCESS_POINT_UPDATED: 'Punto de acceso actualizado',
  ACCESS_POINT_DEACTIVATED: 'Punto de acceso desactivado',
  ACCESS_DEVICE_CREATED: 'Dispositivo de acceso registrado',
  ACCESS_DEVICE_UPDATED: 'Dispositivo de acceso actualizado',
  ACCESS_DEVICE_DEACTIVATED: 'Dispositivo de acceso desactivado',
  ACCESS_DEVICE_REASSIGNED: 'Dispositivo de acceso reasignado',
  PUSH_SUBSCRIPTION_REGISTERED: 'Dispositivo suscrito a notificaciones Push',
  PUSH_SUBSCRIPTION_REVOKED: 'Suscripción de notificaciones Push revocada',
};

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getSummary(actor: RequestUser): Promise<DashboardMetrics> {
    const residentialId = actor.activeResidentialId;
    const isPlatformScope = actor.isPlatformAdmin && !residentialId;

    if (!isPlatformScope && !residentialId) {
      throw new BadRequestException(
        'Debe contar con un residencial activo para consultar el dashboard',
      );
    }

    const now = new Date();
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);

    const tenantFilter = isPlatformScope ? {} : { residentialId: residentialId! };

    const [
      totalResidentials,
      totalProperties,
      registeredResidents,
      activeInvitations,
      todayVisits,
      registeredEntries,
      registeredExits,
      recentLogs,
    ] = await this.prisma.runWithTenantContext(
      {
        residentialId: isPlatformScope ? null : residentialId!,
        isPlatformAdmin: isPlatformScope,
        actorUserId: actor.userId,
        reason: isPlatformScope ? 'dashboard_platform_summary' : undefined,
      },
      async (tx) =>
        Promise.all([
          isPlatformScope
            ? tx.residential.count({ where: { isActive: true } })
            : Promise.resolve(undefined),
          tx.property.count({ where: { ...tenantFilter, isActive: true } }),
          tx.propertyResident.count({ where: { ...tenantFilter, isActive: true } }),
          tx.invitation.count({
            where: {
              ...tenantFilter,
              status: InvitationStatus.ACTIVE,
              validUntil: { gte: now },
            },
          }),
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
              direction: AccessDirection.ENTRY,
              result: AccessEventResult.AUTHORIZED,
            },
          }),
          tx.accessEvent.count({
            where: {
              ...tenantFilter,
              direction: AccessDirection.EXIT,
              result: AccessEventResult.AUTHORIZED,
            },
          }),
          tx.auditLog.findMany({
            where: isPlatformScope ? {} : { residentialId: residentialId! },
            include: {
              actorUser: { select: { firstName: true, lastName: true, email: true } },
            },
            orderBy: { createdAt: 'desc' },
            take: 10,
          }),
        ]),
    );

    return {
      scope: isPlatformScope ? 'platform' : 'residential',
      residentialId,
      ...(totalResidentials !== undefined ? { totalResidentials } : {}),
      totalProperties,
      registeredResidents,
      activeInvitations,
      todayVisits,
      registeredEntries,
      registeredExits,
      recentActivity: recentLogs.map((log) => ({
        id: log.id,
        action: log.action,
        entityType: log.entityType,
        entityId: log.entityId,
        actorName: log.actorUser
          ? `${log.actorUser.firstName} ${log.actorUser.lastName}`
          : 'Sistema',
        description: ACTION_LABELS[log.action] ?? log.action,
        createdAt: log.createdAt.toISOString(),
      })),
    };
  }
}

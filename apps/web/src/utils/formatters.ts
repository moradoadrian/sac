import {
  AccessDeviceStatus,
  AccessDeviceType,
  AccessDirection,
  AccessEventResult,
  AccessMethod,
  AccessPointType,
  InvitationStatus,
  InvitationType,
  NotificationType,
  PropertyType,
  ResidentRelationship,
  RoleCode,
  VehicleType,
} from '@sac/shared-types';

export function formatDateTime(iso: string | Date | null | undefined): string {
  if (!iso) return '—';
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  return new Intl.DateTimeFormat('es-MX', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function formatDate(iso: string | Date | null | undefined): string {
  if (!iso) return '—';
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  return new Intl.DateTimeFormat('es-MX', {
    dateStyle: 'medium',
  }).format(date);
}

export function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

export function getValidityBadge(
  isActive: boolean,
  validFrom: string | null | undefined,
  validUntil: string | null | undefined,
): { label: string; severity: 'success' | 'info' | 'warn' | 'danger' } {
  if (!isActive) return { label: 'Inactivo', severity: 'danger' };
  const now = Date.now();
  if (validFrom && new Date(validFrom).getTime() > now) {
    return { label: 'Programado', severity: 'info' };
  }
  if (validUntil && new Date(validUntil).getTime() < now) {
    return { label: 'Vencido', severity: 'warn' };
  }
  return { label: 'Vigente', severity: 'success' };
}

export function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return 'Hace un momento';
  if (minutes < 60) return `Hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Hace ${hours} h`;
  const days = Math.floor(hours / 24);
  return `Hace ${days} d`;
}

export const ROLE_LABELS: Record<RoleCode, string> = {
  [RoleCode.SUPERADMIN]: 'Superadmin',
  [RoleCode.ADMIN]: 'Administrador',
  [RoleCode.RESIDENT]: 'Residente',
  [RoleCode.GUARD]: 'Vigilante',
};

export const PROPERTY_TYPE_LABELS: Record<PropertyType, string> = {
  [PropertyType.HOUSE]: 'Casa',
  [PropertyType.APARTMENT]: 'Departamento',
  [PropertyType.LOT]: 'Terreno / Lote',
  [PropertyType.COMMERCIAL]: 'Local comercial',
};

export const RELATIONSHIP_LABELS: Record<ResidentRelationship, string> = {
  [ResidentRelationship.OWNER]: 'Propietario',
  [ResidentRelationship.FAMILY]: 'Familiar',
  [ResidentRelationship.TENANT]: 'Inquilino',
};

export const VEHICLE_TYPE_LABELS: Record<VehicleType, string> = {
  [VehicleType.CAR]: 'Automóvil',
  [VehicleType.SUV]: 'SUV / Camioneta',
  [VehicleType.PICKUP]: 'Pickup',
  [VehicleType.MOTORCYCLE]: 'Motocicleta',
  [VehicleType.VAN]: 'Van',
  [VehicleType.OTHER]: 'Otro',
};

export const INVITATION_TYPE_LABELS: Record<InvitationType, string> = {
  [InvitationType.SINGLE_USE]: 'Uso único',
  [InvitationType.MULTIPLE_USE]: 'Múltiple uso',
};

export const INVITATION_STATUS_META: Record<
  InvitationStatus,
  { label: string; severity: 'success' | 'info' | 'warn' | 'danger' | 'secondary' }
> = {
  [InvitationStatus.PENDING]: { label: 'Programada', severity: 'info' },
  [InvitationStatus.ACTIVE]: { label: 'Activa', severity: 'success' },
  [InvitationStatus.USED]: { label: 'Utilizada', severity: 'secondary' },
  [InvitationStatus.EXPIRED]: { label: 'Vencida', severity: 'warn' },
  [InvitationStatus.REVOKED]: { label: 'Revocada', severity: 'danger' },
  [InvitationStatus.CANCELLED]: { label: 'Cancelada', severity: 'danger' },
};

export const ACCESS_DIRECTION_LABELS: Record<AccessDirection, string> = {
  [AccessDirection.ENTRY]: 'Entrada',
  [AccessDirection.EXIT]: 'Salida',
};

export const ACCESS_METHOD_LABELS: Record<AccessMethod, string> = {
  [AccessMethod.QR]: 'Código QR',
  [AccessMethod.MANUAL]: 'Manual',
  [AccessMethod.RESIDENT_TAG]: 'Tag residente',
};

export const ACCESS_POINT_TYPE_LABELS: Record<AccessPointType, string> = {
  [AccessPointType.MAIN_GATE]: 'Acceso principal',
  [AccessPointType.PEDESTRIAN]: 'Peatonal',
  [AccessPointType.SERVICE]: 'Servicio',
  [AccessPointType.PARKING]: 'Estacionamiento',
  [AccessPointType.OTHER]: 'Otro',
};

export const ACCESS_DEVICE_TYPE_LABELS: Record<AccessDeviceType, string> = {
  [AccessDeviceType.QR_SCANNER]: 'Escáner QR',
  [AccessDeviceType.TABLET]: 'Tablet caseta',
  [AccessDeviceType.BARRIER_CONTROLLER]: 'Controlador de barrera',
  [AccessDeviceType.LPR_CAMERA]: 'Cámara LPR',
  [AccessDeviceType.CAMERA]: 'Cámara de vigilancia',
  [AccessDeviceType.ACCESS_TERMINAL]: 'Terminal de acceso',
  [AccessDeviceType.OTHER]: 'Otro',
};

export const ACCESS_DEVICE_STATUS_META: Record<
  AccessDeviceStatus,
  { label: string; severity: 'success' | 'info' | 'warn' | 'danger' | 'secondary' }
> = {
  [AccessDeviceStatus.ONLINE]: { label: 'En línea', severity: 'success' },
  [AccessDeviceStatus.OFFLINE]: { label: 'Sin conexión', severity: 'secondary' },
  [AccessDeviceStatus.MAINTENANCE]: { label: 'Mantenimiento', severity: 'warn' },
  [AccessDeviceStatus.INACTIVE]: { label: 'Inactivo', severity: 'danger' },
};

export const NOTIFICATION_TYPE_META: Record<
  NotificationType,
  { label: string; severity: 'success' | 'info' | 'warn' | 'danger' | 'secondary'; icon: string }
> = {
  [NotificationType.VISITOR_ARRIVED]: {
    label: 'Llegada de visitante',
    severity: 'success',
    icon: 'pi pi-sign-in',
  },
  [NotificationType.VISITOR_LEFT]: {
    label: 'Salida de visitante',
    severity: 'info',
    icon: 'pi pi-sign-out',
  },
  [NotificationType.ACCESS_DENIED]: {
    label: 'Acceso rechazado',
    severity: 'danger',
    icon: 'pi pi-ban',
  },
  [NotificationType.SYSTEM]: {
    label: 'Sistema',
    severity: 'secondary',
    icon: 'pi pi-info-circle',
  },
};

export const ACCESS_RESULT_META: Record<
  AccessEventResult,
  { label: string; severity: 'success' | 'info' | 'warn' | 'danger' | 'secondary' }
> = {
  [AccessEventResult.AUTHORIZED]: { label: 'Autorizado', severity: 'success' },
  [AccessEventResult.DENIED]: { label: 'Rechazado', severity: 'danger' },
  [AccessEventResult.EXPIRED]: { label: 'Vencido', severity: 'warn' },
  [AccessEventResult.REVOKED]: { label: 'Revocado', severity: 'danger' },
  [AccessEventResult.ALREADY_USED]: { label: 'Ya utilizado', severity: 'warn' },
  [AccessEventResult.LIMIT_REACHED]: { label: 'Límite alcanzado', severity: 'warn' },
};

export function slugifyPreview(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export enum RoleCode {
  SUPERADMIN = 'SUPERADMIN',
  ADMIN = 'ADMIN',
  RESIDENT = 'RESIDENT',
  GUARD = 'GUARD',
}

export enum PermissionCode {
  PLATFORM_MANAGE = 'platform:manage',
  RESIDENTIALS_CREATE = 'residentials:create',
  RESIDENTIALS_READ = 'residentials:read',
  RESIDENTIALS_UPDATE = 'residentials:update',
  RESIDENTIALS_TOGGLE = 'residentials:toggle',

  USERS_CREATE = 'users:create',
  USERS_READ = 'users:read',
  USERS_UPDATE = 'users:update',
  USERS_TOGGLE = 'users:toggle',
  MEMBERSHIPS_MANAGE = 'memberships:manage',
  ROLES_READ = 'roles:read',

  PROPERTIES_CREATE = 'properties:create',
  PROPERTIES_READ = 'properties:read',
  PROPERTIES_UPDATE = 'properties:update',
  PROPERTIES_TOGGLE = 'properties:toggle',

  RESIDENTS_CREATE = 'residents:create',
  RESIDENTS_READ = 'residents:read',
  RESIDENTS_UPDATE = 'residents:update',
  RESIDENTS_DELETE = 'residents:delete',

  AUTHORIZED_CONTACTS_CREATE = 'authorized_contacts:create',
  AUTHORIZED_CONTACTS_READ = 'authorized_contacts:read',
  AUTHORIZED_CONTACTS_UPDATE = 'authorized_contacts:update',
  AUTHORIZED_CONTACTS_DELETE = 'authorized_contacts:delete',

  VEHICLES_CREATE = 'vehicles:create',
  VEHICLES_READ = 'vehicles:read',
  VEHICLES_UPDATE = 'vehicles:update',
  VEHICLES_DELETE = 'vehicles:delete',

  VISITORS_CREATE = 'visitors:create',
  VISITORS_READ = 'visitors:read',
  VISITORS_UPDATE = 'visitors:update',
  VISITORS_DELETE = 'visitors:delete',

  INVITATIONS_CREATE = 'invitations:create',
  INVITATIONS_READ = 'invitations:read',
  INVITATIONS_REVOKE = 'invitations:revoke',
  INVITATIONS_VALIDATE = 'invitations:validate',

  ACCESS_READ = 'access:read',
  ACCESS_REGISTER = 'access:register',
  ACCESS_MANUAL = 'access:manual',

  ACCESS_EVENTS_CREATE = 'access_events:create',
  ACCESS_EVENTS_READ = 'access_events:read',
  ACCESS_EVENTS_MANUAL = 'access_events:manual',
  ACCESS_EVENTS_EXIT = 'access_events:exit',
  ACCESS_EVENTS_READ_ALL = 'access_events:read:all',

  ACCESS_POINTS_READ = 'access_points:read',
  ACCESS_POINTS_CREATE = 'access_points:create',
  ACCESS_POINTS_UPDATE = 'access_points:update',
  ACCESS_POINTS_MANAGE = 'access_points:manage',

  ACCESS_DEVICES_READ = 'access_devices:read',
  ACCESS_DEVICES_CREATE = 'access_devices:create',
  ACCESS_DEVICES_UPDATE = 'access_devices:update',
  ACCESS_DEVICES_MANAGE = 'access_devices:manage',

  NOTIFICATIONS_READ = 'notifications:read',
  NOTIFICATIONS_UPDATE = 'notifications:update',
  RESIDENT_ACCESS_HISTORY_READ = 'resident_access_history:read',

  DASHBOARD_READ = 'dashboard:read',
  AUDIT_READ = 'audit:read',
}

export enum PropertyType {
  HOUSE = 'HOUSE',
  APARTMENT = 'APARTMENT',
  LOT = 'LOT',
  COMMERCIAL = 'COMMERCIAL',
}

export enum ResidentRelationship {
  OWNER = 'OWNER',
  FAMILY = 'FAMILY',
  TENANT = 'TENANT',
}

export enum VehicleType {
  CAR = 'CAR',
  SUV = 'SUV',
  PICKUP = 'PICKUP',
  MOTORCYCLE = 'MOTORCYCLE',
  VAN = 'VAN',
  OTHER = 'OTHER',
}

export enum MembershipStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  SUSPENDED = 'SUSPENDED',
}

export enum InvitationType {
  SINGLE_USE = 'SINGLE_USE',
  MULTIPLE_USE = 'MULTIPLE_USE',
}

export enum InvitationStatus {
  PENDING = 'PENDING',
  ACTIVE = 'ACTIVE',
  USED = 'USED',
  EXPIRED = 'EXPIRED',
  REVOKED = 'REVOKED',
  CANCELLED = 'CANCELLED',
}

export enum InvitationValidationCode {
  INVITATION_VALID = 'INVITATION_VALID',
  INVITATION_EXPIRED = 'INVITATION_EXPIRED',
  INVITATION_REVOKED = 'INVITATION_REVOKED',
  INVITATION_ALREADY_USED = 'INVITATION_ALREADY_USED',
  INVITATION_LIMIT_REACHED = 'INVITATION_LIMIT_REACHED',
  INVITATION_NOT_FOUND = 'INVITATION_NOT_FOUND',
  INVITATION_NOT_YET_VALID = 'INVITATION_NOT_YET_VALID',
}

export enum AccessDirection {
  ENTRY = 'ENTRY',
  EXIT = 'EXIT',
}

export enum AccessMethod {
  QR = 'QR',
  MANUAL = 'MANUAL',
  RESIDENT_TAG = 'RESIDENT_TAG',
}

export enum AccessEventResult {
  AUTHORIZED = 'AUTHORIZED',
  DENIED = 'DENIED',
  EXPIRED = 'EXPIRED',
  REVOKED = 'REVOKED',
  ALREADY_USED = 'ALREADY_USED',
  LIMIT_REACHED = 'LIMIT_REACHED',
}

export enum AccessPointType {
  MAIN_GATE = 'MAIN_GATE',
  PEDESTRIAN = 'PEDESTRIAN',
  SERVICE = 'SERVICE',
  PARKING = 'PARKING',
  OTHER = 'OTHER',
}

export enum AccessDeviceType {
  QR_SCANNER = 'QR_SCANNER',
  TABLET = 'TABLET',
  BARRIER_CONTROLLER = 'BARRIER_CONTROLLER',
  LPR_CAMERA = 'LPR_CAMERA',
  CAMERA = 'CAMERA',
  ACCESS_TERMINAL = 'ACCESS_TERMINAL',
  OTHER = 'OTHER',
}

export enum AccessDeviceStatus {
  ONLINE = 'ONLINE',
  OFFLINE = 'OFFLINE',
  MAINTENANCE = 'MAINTENANCE',
  INACTIVE = 'INACTIVE',
}

export enum NotificationType {
  VISITOR_ARRIVED = 'VISITOR_ARRIVED',
  VISITOR_LEFT = 'VISITOR_LEFT',
  ACCESS_DENIED = 'ACCESS_DENIED',
  SYSTEM = 'SYSTEM',
}

export interface UserMembershipSummary {
  membershipId: string;
  residentialId: string;
  residentialName: string;
  residentialSlug: string;
  residentialIsActive: boolean;
  status: MembershipStatus;
  roles: RoleCode[];
  permissions: PermissionCode[];
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  isActive: boolean;
  isPlatformAdmin: boolean;
  activeResidentialId: string | null;
  memberships: UserMembershipSummary[];
  activeRoles: RoleCode[];
  activePermissions: PermissionCode[];
  createdAt: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface DashboardMetrics {
  scope: 'platform' | 'residential';
  residentialId: string | null;
  totalResidentials?: number;
  totalProperties: number;
  registeredResidents: number;
  activeInvitations: number;
  todayVisits: number;
  registeredEntries: number;
  registeredExits: number;
  recentActivity: RecentActivityItem[];
}

export interface RecentActivityItem {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actorName: string;
  description: string;
  createdAt: string;
}

export interface ResidentialDto {
  id: string;
  name: string;
  slug: string;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  postalCode: string | null;
  timezone: string;
  contactEmail: string | null;
  contactPhone: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  _count?: {
    properties: number;
    members: number;
  };
}

export interface PropertyDto {
  id: string;
  residentialId: string;
  identifier: string;
  type: PropertyType;
  street: string | null;
  building: string | null;
  floor: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  residentsCount?: number;
  authorizedContactsCount?: number;
}

export interface PropertyResidentDto {
  id: string;
  residentialId: string;
  propertyId: string;
  userId: string;
  relationship: ResidentRelationship;
  isPrimary: boolean;
  canCreateInvitations: boolean;
  isActive: boolean;
  validFrom: string | null;
  validUntil: string | null;
  createdAt: string;
  updatedAt: string;
  user?: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    phone: string | null;
    isActive: boolean;
  };
  property?: {
    id: string;
    identifier: string;
    type: PropertyType;
  };
}

export interface AuthorizedContactDto {
  id: string;
  residentialId: string;
  propertyId: string;
  fullName: string;
  phone: string;
  email: string | null;
  relationship: string;
  notes: string | null;
  isActive: boolean;
  validFrom: string | null;
  validUntil: string | null;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
  property?: {
    id: string;
    identifier: string;
    type: PropertyType;
  };
}

export interface VehicleDto {
  id: string;
  residentialId: string;
  propertyId: string | null;
  ownerUserId: string;
  licensePlate: string;
  vehicleType: VehicleType;
  brand: string | null;
  model: string | null;
  color: string | null;
  year: number | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  property?: {
    id: string;
    identifier: string;
    type: PropertyType;
  } | null;
  owner?: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    phone: string | null;
    isActive: boolean;
  };
}

export interface UserSummaryDto {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  isActive: boolean;
  isPlatformAdmin: boolean;
  createdAt: string;
  updatedAt: string;
  memberships: Array<{
    id: string;
    residentialId: string;
    residentialName: string;
    status: MembershipStatus;
    roles: RoleCode[];
  }>;
}

export interface VisitorDto {
  id: string;
  residentialId: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  documentType: string | null;
  documentLast4: string | null;
  notes: string | null;
  isActive: boolean;
  invitationsCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface InvitationVehicleDto {
  id: string;
  licensePlate: string;
  vehicleType: VehicleType | null;
  brand: string | null;
  model: string | null;
  color: string | null;
}

export interface InvitationDto {
  id: string;
  residentialId: string;
  propertyId: string;
  visitorId: string;
  createdByUserId: string;
  type: InvitationType;
  status: InvitationStatus;
  effectiveStatus: InvitationStatus;
  validFrom: string;
  validUntil: string;
  maxEntries: number;
  entriesCount: number;
  remainingEntries: number;
  companionsCount: number;
  purpose: string | null;
  notes: string | null;
  revokedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
  visitor?: {
    id: string;
    fullName: string;
    phone: string | null;
    documentType: string | null;
    documentLast4: string | null;
  };
  property?: {
    id: string;
    identifier: string;
    type: PropertyType;
    street: string | null;
    building: string | null;
  };
  createdBy?: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
  };
  vehicles?: InvitationVehicleDto[];
}

export interface InvitationWithQrResponse {
  invitation: InvitationDto;
  qrToken: string;
  tokenExpiresAt: string;
}

export interface InvitationQrMetaResponse {
  invitationId: string;
  status: InvitationStatus;
  effectiveStatus: InvitationStatus;
  type: InvitationType;
  validFrom: string;
  validUntil: string;
  maxEntries: number;
  entriesCount: number;
  hasActiveToken: boolean;
  tokenExpiresAt: string | null;
  canRegenerate: boolean;
  tokenNotice: string;
}

export interface ValidateInvitationResponse {
  valid: boolean;
  code: InvitationValidationCode;
  message: string;
  validatedAt: string;
  invitation?: {
    id: string;
    type: InvitationType;
    status: InvitationStatus;
    validFrom: string;
    validUntil: string;
    entriesCount: number;
    maxEntries: number;
    remainingEntries: number;
    companionsCount: number;
    purpose: string | null;
    notes: string | null;
    visitor: {
      fullName: string;
      documentType: string | null;
      documentLast4: string | null;
    };
    property: {
      id: string;
      identifier: string;
      type: PropertyType;
      street: string | null;
      building: string | null;
    };
    resident: {
      firstName: string;
      lastName: string;
    };
    vehicles: InvitationVehicleDto[];
  };
}

export interface AccessPointDto {
  id: string;
  residentialId: string;
  code: string;
  name: string;
  description: string | null;
  type: AccessPointType;
  isActive: boolean;
  config: Record<string, unknown> | null;
  devicesCount?: number;
  activeDevicesCount?: number;
  eventsCount?: number;
  devices?: AccessDeviceSummaryDto[];
  createdAt: string;
  updatedAt: string;
}

export interface AccessDeviceSummaryDto {
  id: string;
  name: string;
  serialNumber: string | null;
  deviceType: AccessDeviceType;
  operationalStatus: AccessDeviceStatus;
  isActive: boolean;
  lastSeenAt: string | null;
}

export interface AccessDeviceDto {
  id: string;
  residentialId: string;
  accessPointId: string;
  name: string;
  serialNumber: string | null;
  deviceType: AccessDeviceType;
  operationalStatus: AccessDeviceStatus;
  isActive: boolean;
  lastSeenAt: string | null;
  config: Record<string, unknown> | null;
  eventsCount?: number;
  accessPoint?: {
    id: string;
    code: string;
    name: string;
    type: AccessPointType;
    isActive: boolean;
  };
  createdAt: string;
  updatedAt: string;
}

export interface AccessEventDto {
  id: string;
  residentialId: string;
  residentialName?: string;
  accessPointId: string;
  accessDeviceId: string | null;
  invitationId: string | null;
  propertyId: string | null;
  visitorId: string | null;
  vehicleId: string | null;
  guardUserId: string | null;
  relatedEntryEventId: string | null;
  exitEventId: string | null;
  hasExit: boolean;
  direction: AccessDirection;
  eventType: AccessDirection;
  method: AccessMethod;
  result: AccessEventResult;
  licensePlate: string | null;
  manualJustification: string | null;
  notes: string | null;
  metadata: Record<string, unknown> | null;
  occurredAt: string;
  createdAt: string;
  accessPoint?: {
    id: string;
    code: string;
    name: string;
    type: AccessPointType;
  };
  visitor?: {
    id: string;
    fullName: string;
    phone: string | null;
    documentType: string | null;
    documentLast4: string | null;
  } | null;
  property?: {
    id: string;
    identifier: string;
    type: PropertyType;
    street: string | null;
    building: string | null;
  } | null;
  vehicle?: {
    id: string;
    licensePlate: string;
    vehicleType: VehicleType;
    brand: string | null;
    model: string | null;
    color: string | null;
  } | null;
  invitation?: {
    id: string;
    type: InvitationType;
    status: InvitationStatus;
    entriesCount: number;
    maxEntries: number;
    companionsCount: number;
    purpose: string | null;
  } | null;
  guard?: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
  } | null;
}

export interface QrEntryResponse {
  authorized: boolean;
  result: AccessEventResult;
  validationCode: InvitationValidationCode;
  message: string;
  event: AccessEventDto;
  invitation?: ValidateInvitationResponse['invitation'];
}

export interface AccessControlSummaryDto {
  scope: 'platform' | 'residential';
  residentialId: string | null;
  todayEntries: number;
  todayExits: number;
  visitorsInside: number;
  todayDenied: number;
  todayManualEntries: number;
  recentEvents: AccessEventDto[];
}

export interface NotificationDto {
  id: string;
  residentialId: string;
  userId: string;
  propertyId: string | null;
  accessEventId: string | null;
  type: NotificationType;
  title: string;
  message: string;
  isRead: boolean;
  readAt: string | null;
  metadata: Record<string, unknown> | null;
  property?: {
    id: string;
    identifier: string;
  } | null;
  createdAt: string;
}

export interface RealtimeAccessEventPayload {
  eventId: string;
  residentialId: string;
  propertyId: string | null;
  propertyIdentifier: string | null;
  visitorName: string | null;
  accessPointName: string | null;
  direction: AccessDirection;
  method: AccessMethod;
  result: AccessEventResult;
  occurredAt: string;
}

export interface RealtimeNotificationsReadPayload {
  notificationId: string | null;
  all: boolean;
  unreadCount: number;
  readAt: string;
}

export interface WebPushPublicConfigDto {
  enabled: boolean;
  vapidPublicKey: string | null;
}

export interface PushSubscriptionDto {
  id: string;
  userId: string;
  residentialId: string;
  endpointHost: string;
  userAgent: string | null;
  isActive: boolean;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

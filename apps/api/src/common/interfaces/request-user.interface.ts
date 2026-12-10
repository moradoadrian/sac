import { PermissionCode, RoleCode } from '@sac/shared-types';

export interface RequestUser {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  sessionId: string;
  isPlatformAdmin: boolean;
  activeResidentialId: string | null;
  activeRoles: RoleCode[];
  activePermissions: PermissionCode[];
  allowedResidentialIds: string[];
}

export interface AuthenticatedRequest {
  user?: RequestUser;
  cookies?: Record<string, string>;
  headers: Record<string, string | string[] | undefined>;
  method: string;
  ip?: string;
  originalUrl?: string;
}

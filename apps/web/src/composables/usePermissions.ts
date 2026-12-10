import { computed } from 'vue';
import type { PermissionCode, RoleCode } from '@sac/shared-types';
import { useAuthStore } from '@/stores/auth.store';

export function usePermissions() {
  const auth = useAuthStore();

  return {
    isPlatformAdmin: computed(() => auth.isPlatformAdmin),
    activeRoles: computed(() => auth.user?.activeRoles ?? []),
    can: (permission: PermissionCode) => auth.hasPermission(permission),
    hasRole: (role: RoleCode) => auth.hasRole(role),
  };
}

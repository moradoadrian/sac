import { describe, expect, it, beforeEach, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { MembershipStatus, PermissionCode, RoleCode } from '@sac/shared-types';
import { useAuthStore } from '@/stores/auth.store';
import { authService } from '@/services/auth.service';
import { pushService } from '@/services/push.service';

describe('useAuthStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('evaluates RBAC permissions and platform admin privileges correctly', () => {
    const store = useAuthStore();

    store.user = {
      id: 'u-1',
      email: 'guard@sac.com',
      firstName: 'Carlos',
      lastName: 'Vigilante',
      phone: null,
      isActive: true,
      isPlatformAdmin: false,
      activeResidentialId: 'res-1',
      memberships: [
        {
          membershipId: 'm-1',
          residentialId: 'res-1',
          residentialName: 'Residencial Altavista',
          residentialSlug: 'residencial-altavista',
          residentialIsActive: true,
          status: MembershipStatus.ACTIVE,
          roles: [RoleCode.GUARD],
          permissions: [PermissionCode.DASHBOARD_READ, PermissionCode.ACCESS_REGISTER],
        },
      ],
      activeRoles: [RoleCode.GUARD],
      activePermissions: [PermissionCode.DASHBOARD_READ, PermissionCode.ACCESS_REGISTER],
      createdAt: new Date().toISOString(),
    };

    expect(store.isAuthenticated).toBe(true);
    expect(store.initials).toBe('CV');
    expect(store.activeResidentialName).toBe('Residencial Altavista');
    expect(store.hasRole(RoleCode.GUARD)).toBe(true);
    expect(store.hasPermission(PermissionCode.ACCESS_REGISTER)).toBe(true);
    expect(store.hasPermission(PermissionCode.RESIDENTIALS_CREATE)).toBe(false);

    // SUPERADMIN obtiene permisos globales
    store.user.isPlatformAdmin = true;
    expect(store.hasPermission(PermissionCode.RESIDENTIALS_CREATE)).toBe(true);
  });

  it('revokes device Web Push subscription before completing logout', async () => {
    const store = useAuthStore();
    const callOrder: string[] = [];

    const unsubSpy = vi
      .spyOn(pushService, 'unsubscribeCurrentDevice')
      .mockImplementation(async () => {
        callOrder.push('push.unsubscribe');
      });
    const logoutSpy = vi.spyOn(authService, 'logout').mockImplementation(async () => {
      callOrder.push('auth.logout');
    });

    await store.logout();

    expect(callOrder).toEqual(['push.unsubscribe', 'auth.logout']);
    expect(store.user).toBeNull();
    unsubSpy.mockRestore();
    logoutSpy.mockRestore();
  });
});

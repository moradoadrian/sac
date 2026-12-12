import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import type { AuthenticatedUser, PermissionCode, ResidentialDto, RoleCode } from '@sac/shared-types';
import { authService, type LoginPayload } from '@/services/auth.service';
import { residentialsService } from '@/services/residentials.service';
import { pushService } from '@/services/push.service';

export const useAuthStore = defineStore('auth', () => {
  const user = ref<AuthenticatedUser | null>(null);
  const initialized = ref(false);
  const loading = ref(false);
  const availableResidentials = ref<Array<{ id: string; name: string; slug: string }>>([]);

  const isAuthenticated = computed(() => Boolean(user.value));
  const isPlatformAdmin = computed(() => Boolean(user.value?.isPlatformAdmin));
  const activeResidentialId = computed(() => user.value?.activeResidentialId ?? null);

  const activeResidentialName = computed(() => {
    if (!activeResidentialId.value) {
      return isPlatformAdmin.value ? 'Vista global (Plataforma)' : 'Sin residencial';
    }
    const found = availableResidentials.value.find((r) => r.id === activeResidentialId.value);
    if (found) return found.name;
    const member = user.value?.memberships.find((m) => m.residentialId === activeResidentialId.value);
    return member?.residentialName ?? 'Residencial activo';
  });

  const fullName = computed(() =>
    user.value ? `${user.value.firstName} ${user.value.lastName}`.trim() : '',
  );

  const initials = computed(() => {
    if (!user.value) return 'SA';
    return `${user.value.firstName.charAt(0)}${user.value.lastName.charAt(0)}`.toUpperCase();
  });

  function hasPermission(permission: PermissionCode): boolean {
    if (!user.value) return false;
    if (user.value.isPlatformAdmin) return true;
    return user.value.activePermissions.includes(permission);
  }

  function hasRole(role: RoleCode): boolean {
    if (!user.value) return false;
    return user.value.activeRoles.includes(role);
  }

  async function syncAvailableResidentials(): Promise<void> {
    if (!user.value) {
      availableResidentials.value = [];
      return;
    }

    if (user.value.isPlatformAdmin) {
      try {
        const res = await residentialsService.list({ isActive: true, limit: 100 });
        availableResidentials.value = res.items.map((r: ResidentialDto) => ({
          id: r.id,
          name: r.name,
          slug: r.slug,
        }));
      } catch {
        availableResidentials.value = user.value.memberships.map((m) => ({
          id: m.residentialId,
          name: m.residentialName,
          slug: m.residentialSlug,
        }));
      }
    } else {
      availableResidentials.value = user.value.memberships.map((m) => ({
        id: m.residentialId,
        name: m.residentialName,
        slug: m.residentialSlug,
      }));
    }
  }

  async function fetchMe(): Promise<AuthenticatedUser | null> {
    loading.value = true;
    try {
      user.value = await authService.me();
      await syncAvailableResidentials();
      return user.value;
    } catch {
      user.value = null;
      availableResidentials.value = [];
      return null;
    } finally {
      initialized.value = true;
      loading.value = false;
    }
  }

  async function login(payload: LoginPayload): Promise<AuthenticatedUser> {
    loading.value = true;
    try {
      user.value = await authService.login(payload);
      initialized.value = true;
      await syncAvailableResidentials();
      return user.value;
    } finally {
      loading.value = false;
    }
  }

  async function logout(): Promise<void> {
    try {
      // Revoca de forma segura la suscripción Web Push de este dispositivo antes de cerrar sesión
      await pushService.unsubscribeCurrentDevice().catch(() => undefined);
      await authService.logout();
    } finally {
      user.value = null;
      availableResidentials.value = [];
      initialized.value = true;
    }
  }

  async function switchResidential(residentialId: string): Promise<void> {
    loading.value = true;
    try {
      user.value = await authService.switchResidential(residentialId);
      await syncAvailableResidentials();
    } finally {
      loading.value = false;
    }
  }

  async function updateProfile(payload: {
    firstName?: string;
    lastName?: string;
    phone?: string;
  }): Promise<AuthenticatedUser> {
    user.value = await authService.updateProfile(payload);
    return user.value;
  }

  return {
    user,
    initialized,
    loading,
    availableResidentials,
    isAuthenticated,
    isPlatformAdmin,
    activeResidentialId,
    activeResidentialName,
    fullName,
    initials,
    hasPermission,
    hasRole,
    fetchMe,
    login,
    logout,
    switchResidential,
    updateProfile,
    syncAvailableResidentials,
  };
});

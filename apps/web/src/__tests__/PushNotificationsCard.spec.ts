import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import PrimeVue from 'primevue/config';
import ToastService from 'primevue/toastservice';
import { PermissionCode, RoleCode } from '@sac/shared-types';
import PushNotificationsCard from '@/components/PushNotificationsCard.vue';
import { useAuthStore } from '@/stores/auth.store';
import * as pushModule from '@/services/push.service';

vi.mock('@/services/push.service', () => ({
  isWebPushSupported: vi.fn(),
  getNotificationPermission: vi.fn(),
  pushService: {
    getPublicConfig: vi.fn(),
    listSubscriptions: vi.fn(),
    getCurrentBrowserSubscription: vi.fn(),
    subscribeCurrentDevice: vi.fn(),
    unsubscribeCurrentDevice: vi.fn(),
    revokeSubscription: vi.fn(),
  },
}));

describe('PushNotificationsCard.vue', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();

    const auth = useAuthStore();
    auth.user = {
      id: 'res-1',
      email: 'resident@sac.local',
      firstName: 'Ana',
      lastName: 'Residente',
      phone: null,
      isActive: true,
      isPlatformAdmin: false,
      activeResidentialId: 'residential-1',
      memberships: [],
      activeRoles: [RoleCode.RESIDENT],
      activePermissions: [
        PermissionCode.NOTIFICATIONS_READ,
        PermissionCode.NOTIFICATIONS_UPDATE,
      ],
      createdAt: new Date().toISOString(),
    };

    vi.mocked(pushModule.pushService.getPublicConfig).mockResolvedValue({
      enabled: true,
      vapidPublicKey: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
    });
    vi.mocked(pushModule.pushService.listSubscriptions).mockResolvedValue([]);
    vi.mocked(pushModule.pushService.getCurrentBrowserSubscription).mockResolvedValue(null);
  });

  it('shows incompatibility message when browser does not support Web Push', async () => {
    vi.mocked(pushModule.isWebPushSupported).mockReturnValue(false);
    vi.mocked(pushModule.getNotificationPermission).mockReturnValue('unsupported');

    const wrapper = mount(PushNotificationsCard, {
      global: { plugins: [PrimeVue, ToastService] },
    });
    await flushPromises();

    expect(wrapper.text()).toContain('No compatible');
    expect(wrapper.text()).toContain('Este navegador o contexto no admite Web Push');
    expect(pushModule.pushService.subscribeCurrentDevice).not.toHaveBeenCalled();
  });

  it('never requests permission on mount, activates on explicit click, and handles deactivation', async () => {
    vi.mocked(pushModule.isWebPushSupported).mockReturnValue(true);
    vi.mocked(pushModule.getNotificationPermission).mockReturnValue('default');

    vi.mocked(pushModule.pushService.subscribeCurrentDevice).mockResolvedValueOnce({
      id: 'sub-1',
      userId: 'res-1',
      residentialId: 'residential-1',
      endpointHost: 'fcm.googleapis.com',
      userAgent: 'Chrome',
      isActive: true,
      lastUsedAt: null,
      revokedAt: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const wrapper = mount(PushNotificationsCard, {
      global: { plugins: [PrimeVue, ToastService] },
    });
    await flushPromises();

    // No pide permiso al montar
    expect(pushModule.pushService.subscribeCurrentDevice).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain('Activar notificaciones Push');

    // Simular estado suscrito tras el clic
    vi.mocked(pushModule.pushService.listSubscriptions).mockResolvedValueOnce([
      {
        id: 'sub-1',
        userId: 'res-1',
        residentialId: 'residential-1',
        endpointHost: 'fcm.googleapis.com',
        userAgent: 'Chrome',
        isActive: true,
        lastUsedAt: null,
        revokedAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]);
    vi.mocked(pushModule.pushService.getCurrentBrowserSubscription).mockResolvedValueOnce({
      endpoint: 'https://fcm.googleapis.com/send/1',
    } as any);

    const activateBtn = wrapper
      .findAll('button')
      .find((b) => b.text().includes('Activar notificaciones Push'));
    await activateBtn!.trigger('click');
    await flushPromises();

    expect(pushModule.pushService.subscribeCurrentDevice).toHaveBeenCalledTimes(1);
    expect(wrapper.text()).toContain('Activas en este dispositivo');
    expect(wrapper.text()).toContain('fcm.googleapis.com');

    // Desactivar
    vi.mocked(pushModule.pushService.unsubscribeCurrentDevice).mockResolvedValueOnce(undefined);
    vi.mocked(pushModule.pushService.listSubscriptions).mockResolvedValueOnce([]);
    vi.mocked(pushModule.pushService.getCurrentBrowserSubscription).mockResolvedValueOnce(null);

    const deactivateBtn = wrapper
      .findAll('button')
      .find((b) => b.text().includes('Desactivar en este dispositivo'));
    await deactivateBtn!.trigger('click');
    await flushPromises();

    expect(pushModule.pushService.unsubscribeCurrentDevice).toHaveBeenCalledTimes(1);
  });

  it('handles denied browser permissions gracefully', async () => {
    vi.mocked(pushModule.isWebPushSupported).mockReturnValue(true);
    vi.mocked(pushModule.getNotificationPermission).mockReturnValue('denied');

    const wrapper = mount(PushNotificationsCard, {
      global: { plugins: [PrimeVue, ToastService] },
    });
    await flushPromises();

    expect(wrapper.text()).toContain('Permiso bloqueado');
    expect(wrapper.text()).toContain('Has bloqueado las notificaciones');
  });
});

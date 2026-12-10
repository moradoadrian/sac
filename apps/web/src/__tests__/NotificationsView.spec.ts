import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { ref } from 'vue';
import PrimeVue from 'primevue/config';
import ToastService from 'primevue/toastservice';
import {
  NotificationType,
  PermissionCode,
  RoleCode,
} from '@sac/shared-types';
import NotificationsView from '@/modules/notifications/NotificationsView.vue';
import { useAuthStore } from '@/stores/auth.store';
import { notificationsService } from '@/services/notifications.service';
import { realtimeService } from '@/services/realtime.service';

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('@/services/notifications.service', () => ({
  notificationsService: {
    list: vi.fn(),
    markAsRead: vi.fn(),
    markAllAsRead: vi.fn(),
  },
}));

vi.mock('@/services/realtime.service', () => ({
  realtimeService: {
    status: ref('disconnected'),
    on: vi.fn(() => vi.fn()),
    reconnect: vi.fn(),
  },
}));

describe('NotificationsView.vue', () => {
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
        PermissionCode.RESIDENT_ACCESS_HISTORY_READ,
      ],
      createdAt: new Date().toISOString(),
    };
  });

  it('renders notifications, unread count and triggers reconnect button when disconnected', async () => {
    vi.mocked(notificationsService.list).mockResolvedValue({
      items: [
        {
          id: 'n-1',
          residentialId: 'residential-1',
          userId: 'res-1',
          propertyId: 'prop-1',
          accessEventId: 'evt-1',
          type: NotificationType.VISITOR_ARRIVED,
          title: 'Visitante ingresó al residencial',
          message: 'Carlos ingresó a Casa A-1 mediante código QR.',
          isRead: false,
          readAt: null,
          metadata: null,
          property: { id: 'prop-1', identifier: 'Casa A-1' },
          createdAt: new Date().toISOString(),
        },
      ],
      total: 1,
      unreadCount: 1,
      page: 1,
      limit: 20,
      totalPages: 1,
    });

    const wrapper = mount(NotificationsView, {
      global: { plugins: [PrimeVue, ToastService] },
    });
    await flushPromises();

    expect(wrapper.text()).toContain('Centro de notificaciones');
    expect(wrapper.text()).toContain('Visitante ingresó al residencial');
    expect(wrapper.text()).toContain('Marcar todas como leídas');

    const reconnectBtn = wrapper.findAll('button').find((b) => b.text().includes('Reconectar'));
    expect(reconnectBtn).toBeDefined();
    await reconnectBtn!.trigger('click');
    expect(realtimeService.reconnect).toHaveBeenCalled();
  });
});

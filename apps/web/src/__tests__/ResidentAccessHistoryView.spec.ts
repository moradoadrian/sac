import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import PrimeVue from 'primevue/config';
import ToastService from 'primevue/toastservice';
import {
  AccessDirection,
  AccessEventResult,
  AccessMethod,
  PermissionCode,
  PropertyType,
  RoleCode,
} from '@sac/shared-types';
import ResidentAccessHistoryView from '@/modules/residents/ResidentAccessHistoryView.vue';
import { useAuthStore } from '@/stores/auth.store';
import { accessControlService } from '@/services/access-control.service';
import { propertiesService } from '@/services/properties.service';

vi.mock('vue-router', () => ({
  useRoute: () => ({ query: {} }),
}));

vi.mock('@/services/access-control.service', () => ({
  accessControlService: {
    listMyHistory: vi.fn(),
  },
}));

vi.mock('@/services/properties.service', () => ({
  propertiesService: {
    list: vi.fn(),
  },
}));

vi.mock('@/services/realtime.service', () => ({
  realtimeService: {
    on: vi.fn(() => vi.fn()),
  },
}));

describe('ResidentAccessHistoryView.vue', () => {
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
      activePermissions: [PermissionCode.RESIDENT_ACCESS_HISTORY_READ],
      createdAt: new Date().toISOString(),
    };

    vi.mocked(propertiesService.list).mockResolvedValue({
      items: [
        {
          id: 'prop-1',
          residentialId: 'residential-1',
          identifier: 'Casa A-1',
          type: PropertyType.HOUSE,
          street: null,
          building: null,
          floor: null,
          notes: null,
          isActive: true,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
      total: 1,
      page: 1,
      limit: 100,
      totalPages: 1,
    });
  });

  it('renders authorized access history for resident properties and filters by search', async () => {
    vi.mocked(accessControlService.listMyHistory).mockResolvedValue({
      items: [
        {
          id: 'evt-1',
          residentialId: 'residential-1',
          accessPointId: 'ap-1',
          accessDeviceId: null,
          invitationId: 'inv-1',
          propertyId: 'prop-1',
          visitorId: 'vis-1',
          vehicleId: null,
          guardUserId: 'guard-1',
          relatedEntryEventId: null,
          exitEventId: null,
          hasExit: false,
          direction: AccessDirection.ENTRY,
          eventType: AccessDirection.ENTRY,
          method: AccessMethod.QR,
          result: AccessEventResult.AUTHORIZED,
          licensePlate: 'ABC-123-D',
          manualJustification: null,
          notes: null,
          metadata: null,
          visitor: { id: 'vis-1', fullName: 'Pedro Visitante', phone: null, documentType: null, documentLast4: null },
          property: { id: 'prop-1', identifier: 'Casa A-1', type: PropertyType.HOUSE, street: null, building: null },
          occurredAt: new Date().toISOString(),
          createdAt: new Date().toISOString(),
        },
      ],
      total: 1,
      page: 1,
      limit: 20,
      totalPages: 1,
    });

    const wrapper = mount(ResidentAccessHistoryView, {
      global: { plugins: [PrimeVue, ToastService] },
    });
    await flushPromises();

    expect(wrapper.text()).toContain('Historial de accesos de mis viviendas');
    expect(wrapper.text()).toContain('Pedro Visitante');
    expect(wrapper.text()).toContain('Casa A-1');
    expect(wrapper.text()).toContain('Autorizado');

    const searchInput = wrapper.find('input[placeholder="Buscar por visitante o placas..."]');
    await searchInput.setValue('Pedro');
    const filterBtn = wrapper.findAll('button').find((b) => b.text().includes('Filtrar'));
    await filterBtn!.trigger('click');
    await flushPromises();

    expect(accessControlService.listMyHistory).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: 'Pedro' }),
    );
  });
});

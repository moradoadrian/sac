import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import PrimeVue from 'primevue/config';
import ToastService from 'primevue/toastservice';
import {
  AccessDeviceStatus,
  AccessDeviceType,
  AccessPointType,
  PermissionCode,
  RoleCode,
} from '@sac/shared-types';
import AccessControlConfigView from '@/modules/access-control/AccessControlConfigView.vue';
import { useAuthStore } from '@/stores/auth.store';
import { accessInfrastructureService } from '@/services/access-infrastructure.service';

vi.mock('@/services/access-infrastructure.service', () => ({
  accessInfrastructureService: {
    listAccessPoints: vi.fn(),
    getAccessPoint: vi.fn(),
    createAccessPoint: vi.fn(),
    updateAccessPoint: vi.fn(),
    toggleAccessPointStatus: vi.fn(),
    listAccessDevices: vi.fn(),
    createAccessDevice: vi.fn(),
    updateAccessDevice: vi.fn(),
    reassignAccessDevice: vi.fn(),
    toggleAccessDeviceStatus: vi.fn(),
  },
}));

describe('AccessControlConfigView.vue', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();

    const auth = useAuthStore();
    auth.user = {
      id: 'admin-1',
      email: 'admin@sac.local',
      firstName: 'Admin',
      lastName: 'Alpha',
      phone: null,
      isActive: true,
      isPlatformAdmin: false,
      activeResidentialId: 'res-1',
      memberships: [],
      activeRoles: [RoleCode.ADMIN],
      activePermissions: [
        PermissionCode.ACCESS_POINTS_READ,
        PermissionCode.ACCESS_POINTS_CREATE,
        PermissionCode.ACCESS_POINTS_UPDATE,
        PermissionCode.ACCESS_POINTS_MANAGE,
        PermissionCode.ACCESS_DEVICES_READ,
        PermissionCode.ACCESS_DEVICES_CREATE,
        PermissionCode.ACCESS_DEVICES_UPDATE,
        PermissionCode.ACCESS_DEVICES_MANAGE,
      ],
      createdAt: new Date().toISOString(),
    };
  });

  it('renders configured access points and switches to devices tab', async () => {
    vi.mocked(accessInfrastructureService.listAccessPoints).mockResolvedValue([
      {
        id: 'ap-1',
        residentialId: 'res-1',
        code: 'MAIN_GATE',
        name: 'Caseta Principal',
        description: 'Entrada vehicular',
        type: AccessPointType.MAIN_GATE,
        isActive: true,
        config: null,
        devicesCount: 1,
        activeDevicesCount: 1,
        eventsCount: 4,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]);
    vi.mocked(accessInfrastructureService.listAccessDevices).mockResolvedValue({
      items: [
        {
          id: 'dev-1',
          residentialId: 'res-1',
          accessPointId: 'ap-1',
          name: 'Escáner QR Carril 1',
          serialNumber: 'DEV-QR-001',
          deviceType: AccessDeviceType.QR_SCANNER,
          operationalStatus: AccessDeviceStatus.ONLINE,
          isActive: true,
          lastSeenAt: null,
          config: null,
          accessPoint: {
            id: 'ap-1',
            code: 'MAIN_GATE',
            name: 'Caseta Principal',
            type: AccessPointType.MAIN_GATE,
            isActive: true,
          },
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
      total: 1,
      page: 1,
      limit: 15,
      totalPages: 1,
    });

    const wrapper = mount(AccessControlConfigView, {
      global: { plugins: [PrimeVue, ToastService] },
    });
    await flushPromises();

    expect(wrapper.text()).toContain('Caseta Principal');
    expect(wrapper.text()).toContain('MAIN_GATE');
    expect(wrapper.text()).toContain('Nuevo punto de acceso');

    const devicesTabBtn = wrapper
      .findAll('button')
      .find((b) => b.text().includes('Dispositivos (1)'));
    expect(devicesTabBtn).toBeDefined();
    await devicesTabBtn!.trigger('click');
    await flushPromises();

    expect(wrapper.text()).toContain('Escáner QR Carril 1');
    expect(wrapper.text()).toContain('DEV-QR-001');
  });

  it('renders empty state and hides mutation actions for read-only permissions', async () => {
    const auth = useAuthStore();
    auth.user!.activePermissions = [PermissionCode.ACCESS_POINTS_READ];

    vi.mocked(accessInfrastructureService.listAccessPoints).mockResolvedValue([]);

    const wrapper = mount(AccessControlConfigView, {
      global: { plugins: [PrimeVue, ToastService] },
    });
    await flushPromises();

    expect(wrapper.text()).toContain('No hay puntos de acceso configurados');
    expect(wrapper.text()).not.toContain('Nuevo punto de acceso');
    expect(wrapper.text()).not.toContain('Dispositivos (');
  });

  it('shows error banner when loading access points fails', async () => {
    vi.mocked(accessInfrastructureService.listAccessPoints).mockRejectedValue(
      new Error('Fallo de conexión'),
    );
    vi.mocked(accessInfrastructureService.listAccessDevices).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      limit: 15,
      totalPages: 1,
    });

    const wrapper = mount(AccessControlConfigView, {
      global: { plugins: [PrimeVue, ToastService] },
    });
    await flushPromises();

    expect(wrapper.text()).toContain('Fallo de conexión');
  });
});

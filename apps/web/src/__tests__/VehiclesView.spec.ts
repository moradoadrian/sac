import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import PrimeVue from 'primevue/config';
import ToastService from 'primevue/toastservice';
import ConfirmationService from 'primevue/confirmationservice';
import {
  MembershipStatus,
  PermissionCode,
  PropertyType,
  RoleCode,
  VehicleType,
} from '@sac/shared-types';
import { useAuthStore } from '@/stores/auth.store';
import VehiclesView from '@/modules/vehicles/VehiclesView.vue';
import { vehiclesService } from '@/services/vehicles.service';
import { propertiesService } from '@/services/properties.service';

vi.mock('vue-router', () => ({
  useRoute: () => ({ query: {} }),
}));

vi.mock('@/services/vehicles.service', () => ({
  vehiclesService: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    toggleStatus: vi.fn(),
  },
}));

vi.mock('@/services/properties.service', () => ({
  propertiesService: {
    list: vi.fn(),
  },
}));

vi.mock('@/services/residents.service', () => ({
  residentsService: {
    listByProperty: vi.fn().mockResolvedValue([]),
  },
}));

describe('VehiclesView.vue', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    vi.mocked(propertiesService.list).mockResolvedValue({
      items: [
        {
          id: 'prop-1',
          residentialId: 'res-1',
          identifier: 'Casa 10',
          type: PropertyType.HOUSE,
          street: 'Roble',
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
    vi.mocked(vehiclesService.list).mockResolvedValue({
      items: [
        {
          id: 'veh-1',
          residentialId: 'res-1',
          propertyId: 'prop-1',
          ownerUserId: 'u-1',
          licensePlate: 'GTO-999-A',
          vehicleType: VehicleType.SUV,
          brand: 'Toyota',
          model: 'RAV4',
          color: 'Plata',
          year: 2025,
          isActive: true,
          property: { id: 'prop-1', identifier: 'Casa 10', type: PropertyType.HOUSE },
          owner: {
            id: 'u-1',
            email: 'res@sac.com',
            firstName: 'Sofía',
            lastName: 'Mendoza',
            phone: null,
            isActive: true,
          },
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
      total: 1,
      page: 1,
      limit: 10,
      totalPages: 1,
    });
  });

  function mountView() {
    return mount(VehiclesView, {
      global: {
        plugins: [PrimeVue, ToastService, ConfirmationService],
      },
    });
  }

  it('renders vehicle data and hides create button for read-only GUARD role', async () => {
    const auth = useAuthStore();
    auth.user = {
      id: 'guard-1',
      email: 'guard@sac.com',
      firstName: 'Carlos',
      lastName: 'Guardia',
      phone: null,
      isActive: true,
      isPlatformAdmin: false,
      activeResidentialId: 'res-1',
      memberships: [
        {
          membershipId: 'm-1',
          residentialId: 'res-1',
          residentialName: 'Residencial Norte',
          residentialSlug: 'residencial-norte',
          residentialIsActive: true,
          status: MembershipStatus.ACTIVE,
          roles: [RoleCode.GUARD],
          permissions: [PermissionCode.VEHICLES_READ],
        },
      ],
      activeRoles: [RoleCode.GUARD],
      activePermissions: [PermissionCode.VEHICLES_READ],
      createdAt: new Date().toISOString(),
    };

    const wrapper = mountView();
    await flushPromises();

    expect(wrapper.text()).toContain('GTO-999-A');
    expect(wrapper.text()).toContain('Toyota RAV4 2025');
    expect(wrapper.text()).toContain('Casa 10');
    expect(wrapper.text()).toContain('Sofía Mendoza');
    expect(wrapper.text()).not.toContain('Registrar vehículo');
  });

  it('displays Registrar vehículo button for RESIDENT with VEHICLES_CREATE permission', async () => {
    const auth = useAuthStore();
    auth.user = {
      id: 'u-1',
      email: 'res@sac.com',
      firstName: 'Sofía',
      lastName: 'Mendoza',
      phone: null,
      isActive: true,
      isPlatformAdmin: false,
      activeResidentialId: 'res-1',
      memberships: [],
      activeRoles: [RoleCode.RESIDENT],
      activePermissions: [
        PermissionCode.VEHICLES_READ,
        PermissionCode.VEHICLES_CREATE,
        PermissionCode.VEHICLES_UPDATE,
      ],
      createdAt: new Date().toISOString(),
    };

    const wrapper = mountView();
    await flushPromises();

    expect(wrapper.text()).toContain('Registrar vehículo');
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import PrimeVue from 'primevue/config';
import ToastService from 'primevue/toastservice';
import {
  AccessDirection,
  AccessEventResult,
  AccessMethod,
  AccessPointType,
  InvitationStatus,
  InvitationType,
  InvitationValidationCode,
  PermissionCode,
  PropertyType,
  RoleCode,
} from '@sac/shared-types';
import GuardAccessControlView from '@/modules/guard/GuardAccessControlView.vue';
import { useAuthStore } from '@/stores/auth.store';
import { accessControlService } from '@/services/access-control.service';
import { propertiesService } from '@/services/properties.service';
import { visitorsService } from '@/services/visitors.service';

vi.mock('html5-qrcode', () => ({
  Html5Qrcode: vi.fn().mockImplementation(() => ({
    start: vi.fn(),
    stop: vi.fn(),
    clear: vi.fn(),
    isScanning: false,
  })),
}));

vi.mock('@/services/access-control.service', () => ({
  accessControlService: {
    listAccessPoints: vi.fn(),
    initDefaultAccessPoint: vi.fn(),
    getGuardSummary: vi.fn(),
    listInside: vi.fn(),
    listEvents: vi.fn(),
    registerQrEntry: vi.fn(),
    registerExit: vi.fn(),
    registerManualEntry: vi.fn(),
  },
}));

vi.mock('@/services/properties.service', () => ({
  propertiesService: {
    list: vi.fn(),
  },
}));

vi.mock('@/services/visitors.service', () => ({
  visitorsService: {
    list: vi.fn(),
  },
}));

vi.mock('@/services/realtime.service', () => ({
  realtimeService: {
    on: vi.fn(() => vi.fn()),
  },
}));

describe('GuardAccessControlView.vue', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();

    const auth = useAuthStore();
    auth.user = {
      id: 'guard-1',
      email: 'guard@sac.local',
      firstName: 'Vigilante',
      lastName: 'Turno',
      phone: null,
      isActive: true,
      isPlatformAdmin: false,
      activeResidentialId: 'res-1',
      memberships: [],
      activeRoles: [RoleCode.GUARD],
      activePermissions: [
        PermissionCode.ACCESS_EVENTS_CREATE,
        PermissionCode.ACCESS_EVENTS_READ,
        PermissionCode.ACCESS_EVENTS_EXIT,
        PermissionCode.ACCESS_EVENTS_MANUAL,
      ],
      createdAt: new Date().toISOString(),
    };

    vi.mocked(accessControlService.listAccessPoints).mockResolvedValue([
      {
        id: 'ap-1',
        residentialId: 'res-1',
        code: 'MAIN_GATE',
        name: 'Acceso Principal',
        description: null,
        type: AccessPointType.MAIN_GATE,
        isActive: true,
        config: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]);
    vi.mocked(accessControlService.getGuardSummary).mockResolvedValue({
      scope: 'residential',
      residentialId: 'res-1',
      todayEntries: 4,
      todayExits: 2,
      visitorsInside: 2,
      todayDenied: 1,
      todayManualEntries: 1,
      recentEvents: [],
    });
    vi.mocked(accessControlService.listInside).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      limit: 10,
      totalPages: 1,
    });
    vi.mocked(accessControlService.listEvents).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      limit: 15,
      totalPages: 1,
    });
    vi.mocked(propertiesService.list).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      limit: 100,
      totalPages: 1,
    });
    vi.mocked(visitorsService.list).mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      limit: 100,
      totalPages: 1,
    });
  });

  it('loads shift KPIs and registers a valid QR entry', async () => {
    vi.mocked(accessControlService.registerQrEntry).mockResolvedValueOnce({
      authorized: true,
      result: AccessEventResult.AUTHORIZED,
      validationCode: InvitationValidationCode.INVITATION_VALID,
      message: 'Invitación válida y autorizada',
      event: {
        id: 'evt-1',
        residentialId: 'res-1',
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
        licensePlate: null,
        manualJustification: null,
        notes: null,
        metadata: null,
        occurredAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      },
      invitation: {
        id: 'inv-1',
        type: InvitationType.SINGLE_USE,
        status: InvitationStatus.USED,
        validFrom: new Date().toISOString(),
        validUntil: new Date().toISOString(),
        entriesCount: 1,
        maxEntries: 1,
        remainingEntries: 0,
        companionsCount: 0,
        purpose: 'Entrega',
        notes: null,
        visitor: { fullName: 'María Soto', documentType: null, documentLast4: null },
        property: { id: 'prop-1', identifier: 'Casa B-05', type: PropertyType.HOUSE, street: null, building: null },
        resident: { firstName: 'Luis', lastName: 'Gómez' },
        vehicles: [],
      },
    });

    const wrapper = mount(GuardAccessControlView, {
      global: { plugins: [PrimeVue, ToastService] },
    });
    await flushPromises();

    expect(wrapper.text()).toContain('Control de acceso — Caseta');
    expect(wrapper.text()).toContain('Entradas hoy');

    const tokenInput = wrapper.find('input[placeholder="Pegue o capture el token QR"]');
    await tokenInput.setValue('secure_qr_token_abcdefghijklmnopqrstuvwxyz');

    const submitBtn = wrapper
      .findAll('button')
      .find((b) => b.text().includes('Validar y registrar entrada'));
    expect(submitBtn).toBeDefined();
    await submitBtn!.trigger('click');
    await flushPromises();

    expect(accessControlService.registerQrEntry).toHaveBeenCalledWith({
      token: 'secure_qr_token_abcdefghijklmnopqrstuvwxyz',
      accessPointId: 'ap-1',
      licensePlate: undefined,
      notes: undefined,
    });
    expect(wrapper.text()).toContain('ENTRADA AUTORIZADA Y REGISTRADA');
    expect(wrapper.text()).toContain('María Soto');
    expect(wrapper.text()).toContain('Casa B-05');
  });

  it('blocks QR entry offline without calling backend', async () => {
    const onlineSpy = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);

    const wrapper = mount(GuardAccessControlView, {
      global: { plugins: [PrimeVue, ToastService] },
    });
    await flushPromises();

    const tokenInput = wrapper.find('input[placeholder="Pegue o capture el token QR"]');
    await tokenInput.setValue('offline_token_abcdefghijklmnopqrstuvwxyz');

    const submitBtn = wrapper
      .findAll('button')
      .find((b) => b.text().includes('Validar y registrar entrada'));
    await submitBtn!.trigger('click');
    await flushPromises();

    expect(accessControlService.registerQrEntry).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain('Sin conexión a internet');
    onlineSpy.mockRestore();
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import PrimeVue from 'primevue/config';
import ToastService from 'primevue/toastservice';
import {
  InvitationStatus,
  InvitationType,
  InvitationValidationCode,
  PermissionCode,
  PropertyType,
  RoleCode,
} from '@sac/shared-types';
import { useAuthStore } from '@/stores/auth.store';
import GuardValidateView from '@/modules/guard/GuardValidateView.vue';
import QrCodeModal from '@/components/QrCodeModal.vue';
import { invitationsService } from '@/services/invitations.service';

vi.mock('html5-qrcode', () => ({
  Html5Qrcode: vi.fn(),
}));

vi.mock('qrcode', () => ({
  default: {
    toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,SAC_MOCK_QR'),
  },
}));

vi.mock('@/services/invitations.service', () => ({
  invitationsService: {
    validateQr: vi.fn(),
  },
}));

describe('GuardValidateView.vue & QrCodeModal.vue', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('validates a QR token manually and renders authorized visitor/property details', async () => {
    const auth = useAuthStore();
    auth.user = {
      id: 'guard-1',
      email: 'guard@sac.com',
      firstName: 'Marco',
      lastName: 'Guardia',
      phone: null,
      isActive: true,
      isPlatformAdmin: false,
      activeResidentialId: 'res-1',
      memberships: [],
      activeRoles: [RoleCode.GUARD],
      activePermissions: [PermissionCode.INVITATIONS_VALIDATE],
      createdAt: new Date().toISOString(),
    };

    vi.mocked(invitationsService.validateQr).mockResolvedValueOnce({
      valid: true,
      code: InvitationValidationCode.INVITATION_VALID,
      message: 'Invitación válida y autorizada',
      validatedAt: new Date().toISOString(),
      invitation: {
        id: 'inv-1',
        type: InvitationType.SINGLE_USE,
        status: InvitationStatus.USED,
        validFrom: new Date().toISOString(),
        validUntil: new Date(Date.now() + 3_600_000).toISOString(),
        entriesCount: 1,
        maxEntries: 1,
        remainingEntries: 0,
        companionsCount: 2,
        purpose: 'Visita familiar',
        notes: null,
        visitor: { fullName: 'Javier Morales', documentType: 'INE', documentLast4: '4821' },
        property: {
          id: 'p-1',
          identifier: 'Casa 14-B',
          type: PropertyType.HOUSE,
          street: 'Roble',
          building: null,
        },
        resident: { firstName: 'Sofía', lastName: 'Mendoza' },
        vehicles: [],
      },
    });

    const wrapper = mount(GuardValidateView, {
      global: { plugins: [PrimeVue, ToastService] },
    });

    const input = wrapper.find('#manual-token');
    await input.setValue('opaque-secure-token-abcdef123456');
    await wrapper.find('form').trigger('submit.prevent');
    await flushPromises();

    expect(invitationsService.validateQr).toHaveBeenCalledWith(
      'opaque-secure-token-abcdef123456',
      true,
    );
    expect(wrapper.text()).toContain('ACCESO AUTORIZADO');
    expect(wrapper.text()).toContain('Javier Morales');
    expect(wrapper.text()).toContain('Casa 14-B');
  });

  it('displays clear rejection verdict when backend returns INVITATION_REVOKED', async () => {
    const auth = useAuthStore();
    auth.user = {
      id: 'guard-1',
      email: 'guard@sac.com',
      firstName: 'Marco',
      lastName: 'Guardia',
      phone: null,
      isActive: true,
      isPlatformAdmin: false,
      activeResidentialId: 'res-1',
      memberships: [],
      activeRoles: [RoleCode.GUARD],
      activePermissions: [PermissionCode.INVITATIONS_VALIDATE],
      createdAt: new Date().toISOString(),
    };

    vi.mocked(invitationsService.validateQr).mockResolvedValueOnce({
      valid: false,
      code: InvitationValidationCode.INVITATION_REVOKED,
      message: 'La invitación fue revocada',
      validatedAt: new Date().toISOString(),
    });

    const wrapper = mount(GuardValidateView, {
      global: { plugins: [PrimeVue, ToastService] },
    });

    await wrapper.find('#manual-token').setValue('revoked-token-value-1234567890');
    await wrapper.find('form').trigger('submit.prevent');
    await flushPromises();

    expect(wrapper.text()).toContain('ACCESO RECHAZADO');
    expect(wrapper.text()).toContain('INVITATION_REVOKED');
  });

  it('renders QR client-side in QrCodeModal without storing tokens in localStorage', async () => {
    const wrapper = mount(QrCodeModal, {
      props: {
        visible: true,
        qrToken: 'secret-opaque-qr-token-not-persisted',
        invitation: {
          id: 'inv-1',
          residentialId: 'res-1',
          propertyId: 'p-1',
          visitorId: 'v-1',
          createdByUserId: 'u-1',
          type: InvitationType.SINGLE_USE,
          status: InvitationStatus.ACTIVE,
          effectiveStatus: InvitationStatus.ACTIVE,
          validFrom: new Date().toISOString(),
          validUntil: new Date(Date.now() + 3_600_000).toISOString(),
          maxEntries: 1,
          entriesCount: 0,
          remainingEntries: 1,
          companionsCount: 0,
          purpose: null,
          notes: null,
          revokedAt: null,
          cancelledAt: null,
          visitor: {
            id: 'v-1',
            fullName: 'Elena Ruiz',
            phone: null,
            documentType: null,
            documentLast4: null,
          },
          property: {
            id: 'p-1',
            identifier: 'Casa 8',
            type: PropertyType.HOUSE,
            street: null,
            building: null,
          },
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      },
      global: {
        plugins: [PrimeVue, ToastService],
        stubs: { teleport: true },
      },
    });

    await flushPromises();
    expect(localStorage.length).toBe(0);
    expect(wrapper.html()).toContain('data:image/png;base64,SAC_MOCK_QR');
  });
});

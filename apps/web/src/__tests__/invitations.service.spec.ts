import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InvitationType } from '@sac/shared-types';
import { http } from '@/services/http';
import { visitorsService } from '@/services/visitors.service';
import { invitationsService } from '@/services/invitations.service';

vi.mock('@/services/http', () => ({
  http: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

describe('visitorsService & invitationsService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('calls visitor CRUD endpoints cleanly', async () => {
    vi.mocked(http.post).mockResolvedValueOnce({ data: { id: 'v-1' } });
    vi.mocked(http.get).mockResolvedValueOnce({ data: { items: [], total: 0 } });
    vi.mocked(http.delete).mockResolvedValueOnce({ data: { message: 'ok', visitor: { id: 'v-1' } } });

    await visitorsService.create({ fullName: 'Javier Morales', phone: '+524771234567' });
    expect(http.post).toHaveBeenCalledWith('/visitors', {
      fullName: 'Javier Morales',
      phone: '+524771234567',
    });

    await visitorsService.list({ search: 'Javier', page: 1, limit: 10 });
    expect(http.get).toHaveBeenCalledWith('/visitors', {
      params: { search: 'Javier', page: 1, limit: 10 },
    });

    await visitorsService.remove('v-1');
    expect(http.delete).toHaveBeenCalledWith('/visitors/v-1');
  });

  it('calls invitation create, revoke, regenerate-qr, and validate endpoints', async () => {
    vi.mocked(http.post).mockResolvedValue({ data: { ok: true } });

    await invitationsService.create({
      propertyId: 'p-1',
      visitorId: 'v-1',
      type: InvitationType.SINGLE_USE,
      validFrom: '2026-12-10T18:00:00.000Z',
      validUntil: '2026-12-11T06:00:00.000Z',
    });
    expect(http.post).toHaveBeenCalledWith(
      '/invitations',
      expect.objectContaining({ propertyId: 'p-1', visitorId: 'v-1' }),
    );

    await invitationsService.validateQr('opaque-qr-token-1234567890', true);
    expect(http.post).toHaveBeenCalledWith('/invitations/validate', {
      token: 'opaque-qr-token-1234567890',
      consume: true,
    });

    await invitationsService.revoke('inv-1', 'Cancelada');
    expect(http.post).toHaveBeenCalledWith('/invitations/inv-1/revoke', { reason: 'Cancelada' });

    await invitationsService.regenerateQr('inv-1');
    expect(http.post).toHaveBeenCalledWith('/invitations/inv-1/regenerate-qr');
  });
});

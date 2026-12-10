import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccessDirection, AccessEventResult, AccessMethod } from '@sac/shared-types';
import { accessControlService } from '@/services/access-control.service';
import { http } from '@/services/http';

vi.mock('@/services/http', () => ({
  http: {
    get: vi.fn(),
    post: vi.fn(),
  },
}));

describe('accessControlService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('calls QR entry, exit and manual entry endpoints with expected payloads', async () => {
    vi.mocked(http.post)
      .mockResolvedValueOnce({ data: { authorized: true, result: AccessEventResult.AUTHORIZED } } as any)
      .mockResolvedValueOnce({ data: { id: 'exit-1', direction: AccessDirection.EXIT } } as any)
      .mockResolvedValueOnce({ data: { id: 'man-1', method: AccessMethod.MANUAL } } as any);

    await accessControlService.registerQrEntry({
      token: 'secure_qr_token_1234567890',
      accessPointId: 'ap-1',
    });
    expect(http.post).toHaveBeenNthCalledWith(1, '/access-control/entries/qr', {
      token: 'secure_qr_token_1234567890',
      accessPointId: 'ap-1',
    });

    await accessControlService.registerExit({
      entryEventId: 'entry-1',
      accessPointId: 'ap-1',
    });
    expect(http.post).toHaveBeenNthCalledWith(2, '/access-control/exits', {
      entryEventId: 'entry-1',
      accessPointId: 'ap-1',
    });

    await accessControlService.registerManualEntry({
      accessPointId: 'ap-1',
      propertyId: 'prop-1',
      visitorId: 'vis-1',
      manualJustification: 'Autorizado vía telefónica por el propietario',
    });
    expect(http.post).toHaveBeenNthCalledWith(3, '/access-control/entries/manual', {
      accessPointId: 'ap-1',
      propertyId: 'prop-1',
      visitorId: 'vis-1',
      manualJustification: 'Autorizado vía telefónica por el propietario',
    });
  });

  it('queries inside visitors and admin events with filter parameters', async () => {
    vi.mocked(http.get)
      .mockResolvedValueOnce({ data: { items: [], total: 0, page: 1, limit: 10, totalPages: 1 } } as any)
      .mockResolvedValueOnce({ data: { items: [], total: 0, page: 1, limit: 20, totalPages: 1 } } as any);

    await accessControlService.listInside({ search: 'Casa A-1' });
    expect(http.get).toHaveBeenNthCalledWith(1, '/access-control/inside', {
      params: { search: 'Casa A-1' },
    });

    await accessControlService.listAdminEvents({
      direction: AccessDirection.ENTRY,
      result: AccessEventResult.DENIED,
    });
    expect(http.get).toHaveBeenNthCalledWith(2, '/access-control/admin/events', {
      params: {
        direction: AccessDirection.ENTRY,
        result: AccessEventResult.DENIED,
      },
    });
  });
});

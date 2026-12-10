import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccessDeviceType, AccessPointType } from '@sac/shared-types';
import { accessInfrastructureService } from '@/services/access-infrastructure.service';
import { http } from '@/services/http';

vi.mock('@/services/http', () => ({
  http: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
  },
}));

describe('accessInfrastructureService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('calls access-points CRUD endpoints with expected payloads', async () => {
    vi.mocked(http.post).mockResolvedValueOnce({ data: { id: 'ap-1' } } as any);
    vi.mocked(http.patch)
      .mockResolvedValueOnce({ data: { id: 'ap-1', name: 'Caseta Editada' } } as any)
      .mockResolvedValueOnce({ data: { id: 'ap-1', isActive: false } } as any);

    await accessInfrastructureService.createAccessPoint({
      name: 'Caseta Norte',
      type: AccessPointType.MAIN_GATE,
    });
    expect(http.post).toHaveBeenCalledWith('/access-control/access-points', {
      name: 'Caseta Norte',
      type: AccessPointType.MAIN_GATE,
    });

    await accessInfrastructureService.updateAccessPoint('ap-1', { name: 'Caseta Editada' });
    expect(http.patch).toHaveBeenNthCalledWith(1, '/access-control/access-points/ap-1', {
      name: 'Caseta Editada',
    });

    await accessInfrastructureService.toggleAccessPointStatus('ap-1', false);
    expect(http.patch).toHaveBeenNthCalledWith(2, '/access-control/access-points/ap-1/status', {
      isActive: false,
    });
  });

  it('calls access-devices CRUD and reassignment endpoints', async () => {
    vi.mocked(http.post).mockResolvedValueOnce({ data: { id: 'dev-1' } } as any);
    vi.mocked(http.patch)
      .mockResolvedValueOnce({ data: { id: 'dev-1', accessPointId: 'ap-2' } } as any)
      .mockResolvedValueOnce({ data: { id: 'dev-1', isActive: false } } as any);

    await accessInfrastructureService.createAccessDevice({
      name: 'Escáner QR 1',
      accessPointId: 'ap-1',
      deviceType: AccessDeviceType.QR_SCANNER,
      serialNumber: 'QR-001',
    });
    expect(http.post).toHaveBeenCalledWith('/access-control/access-devices', {
      name: 'Escáner QR 1',
      accessPointId: 'ap-1',
      deviceType: AccessDeviceType.QR_SCANNER,
      serialNumber: 'QR-001',
    });

    await accessInfrastructureService.reassignAccessDevice('dev-1', 'ap-2');
    expect(http.patch).toHaveBeenNthCalledWith(1, '/access-control/access-devices/dev-1/reassign', {
      accessPointId: 'ap-2',
    });

    await accessInfrastructureService.toggleAccessDeviceStatus('dev-1', false);
    expect(http.patch).toHaveBeenNthCalledWith(2, '/access-control/access-devices/dev-1/status', {
      isActive: false,
    });
  });
});

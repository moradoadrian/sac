import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VehicleType } from '@sac/shared-types';
import { http } from '@/services/http';
import { vehiclesService } from '@/services/vehicles.service';

vi.mock('@/services/http', () => ({
  http: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

describe('vehiclesService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('calls GET /vehicles with filters and pagination params', async () => {
    const payload = { items: [], total: 0, page: 1, limit: 10, totalPages: 1 };
    vi.mocked(http.get).mockResolvedValueOnce({ data: payload });

    const res = await vehiclesService.list({
      search: 'ABC',
      vehicleType: VehicleType.SUV,
      isActive: true,
      page: 1,
      limit: 10,
    });

    expect(http.get).toHaveBeenCalledWith('/vehicles', {
      params: { search: 'ABC', vehicleType: VehicleType.SUV, isActive: true, page: 1, limit: 10 },
    });
    expect(res).toEqual(payload);
  });

  it('calls POST, PATCH status, GET by property, and DELETE endpoints correctly', async () => {
    vi.mocked(http.post).mockResolvedValueOnce({ data: { id: 'v-1' } });
    vi.mocked(http.get).mockResolvedValueOnce({ data: [{ id: 'v-1' }] });
    vi.mocked(http.patch).mockResolvedValueOnce({ data: { id: 'v-1', isActive: false } });
    vi.mocked(http.delete).mockResolvedValueOnce({ data: { message: 'ok', vehicle: { id: 'v-1' } } });

    await vehiclesService.create({
      propertyId: 'p-1',
      licensePlate: 'GTO-123-A',
      vehicleType: VehicleType.CAR,
      brand: 'Mazda',
    });
    expect(http.post).toHaveBeenCalledWith('/vehicles', {
      propertyId: 'p-1',
      licensePlate: 'GTO-123-A',
      vehicleType: VehicleType.CAR,
      brand: 'Mazda',
    });

    await vehiclesService.listByProperty('p-1');
    expect(http.get).toHaveBeenCalledWith('/vehicles/property/p-1');

    await vehiclesService.toggleStatus('v-1', false);
    expect(http.patch).toHaveBeenCalledWith('/vehicles/v-1/status', { isActive: false });

    await vehiclesService.remove('v-1');
    expect(http.delete).toHaveBeenCalledWith('/vehicles/v-1');
  });
});

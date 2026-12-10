import type { PaginatedResponse, VehicleDto, VehicleType } from '@sac/shared-types';
import { http } from './http';

export interface CreateVehiclePayload {
  propertyId: string;
  ownerUserId?: string;
  licensePlate: string;
  vehicleType?: VehicleType;
  brand?: string;
  model?: string;
  color?: string;
  year?: number;
}

export interface UpdateVehiclePayload {
  propertyId?: string;
  ownerUserId?: string;
  licensePlate?: string;
  vehicleType?: VehicleType;
  brand?: string;
  model?: string;
  color?: string;
  year?: number;
}

export const vehiclesService = {
  async list(params?: {
    search?: string;
    propertyId?: string;
    vehicleType?: VehicleType;
    isActive?: boolean;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResponse<VehicleDto>> {
    const { data } = await http.get<PaginatedResponse<VehicleDto>>('/vehicles', { params });
    return data;
  },

  async listByProperty(propertyId: string): Promise<VehicleDto[]> {
    const { data } = await http.get<VehicleDto[]>(`/vehicles/property/${propertyId}`);
    return data;
  },

  async getOne(id: string): Promise<VehicleDto> {
    const { data } = await http.get<VehicleDto>(`/vehicles/${id}`);
    return data;
  },

  async create(payload: CreateVehiclePayload): Promise<VehicleDto> {
    const { data } = await http.post<VehicleDto>('/vehicles', payload);
    return data;
  },

  async update(id: string, payload: UpdateVehiclePayload): Promise<VehicleDto> {
    const { data } = await http.patch<VehicleDto>(`/vehicles/${id}`, payload);
    return data;
  },

  async toggleStatus(id: string, isActive: boolean): Promise<VehicleDto> {
    const { data } = await http.patch<VehicleDto>(`/vehicles/${id}/status`, { isActive });
    return data;
  },

  async remove(id: string): Promise<{ message: string; vehicle: VehicleDto }> {
    const { data } = await http.delete<{ message: string; vehicle: VehicleDto }>(`/vehicles/${id}`);
    return data;
  },
};

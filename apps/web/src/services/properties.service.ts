import type { PaginatedResponse, PropertyDto, PropertyType } from '@sac/shared-types';
import { http } from './http';

export interface CreatePropertyPayload {
  identifier: string;
  type: PropertyType;
  street?: string;
  building?: string;
  floor?: string;
  notes?: string;
}

export const propertiesService = {
  async list(params?: {
    search?: string;
    type?: PropertyType;
    isActive?: boolean;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResponse<PropertyDto>> {
    const { data } = await http.get<PaginatedResponse<PropertyDto>>('/properties', { params });
    return data;
  },

  async create(payload: CreatePropertyPayload): Promise<PropertyDto> {
    const { data } = await http.post<PropertyDto>('/properties', payload);
    return data;
  },

  async update(id: string, payload: Partial<CreatePropertyPayload>): Promise<PropertyDto> {
    const { data } = await http.patch<PropertyDto>(`/properties/${id}`, payload);
    return data;
  },

  async toggleStatus(id: string, isActive: boolean): Promise<PropertyDto> {
    const { data } = await http.patch<PropertyDto>(`/properties/${id}/status`, { isActive });
    return data;
  },
};

import type { PaginatedResponse, ResidentialDto } from '@sac/shared-types';
import { http } from './http';

export interface CreateResidentialPayload {
  name: string;
  slug?: string;
  address?: string;
  city?: string;
  state?: string;
  country?: string;
  postalCode?: string;
  timezone?: string;
  contactEmail?: string;
  contactPhone?: string;
  initialAdmin?: {
    email: string;
    firstName: string;
    lastName: string;
    phone?: string;
    password?: string;
  };
}

export const residentialsService = {
  async list(params?: {
    search?: string;
    isActive?: boolean;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResponse<ResidentialDto>> {
    const { data } = await http.get<PaginatedResponse<ResidentialDto>>('/residentials', { params });
    return data;
  },

  async create(payload: CreateResidentialPayload): Promise<ResidentialDto> {
    const { data } = await http.post<ResidentialDto>('/residentials', payload);
    return data;
  },

  async update(id: string, payload: Partial<CreateResidentialPayload>): Promise<ResidentialDto> {
    const { data } = await http.patch<ResidentialDto>(`/residentials/${id}`, payload);
    return data;
  },

  async toggleStatus(id: string, isActive: boolean): Promise<ResidentialDto> {
    const { data } = await http.patch<ResidentialDto>(`/residentials/${id}/status`, { isActive });
    return data;
  },
};

import type { AuthorizedContactDto, PaginatedResponse } from '@sac/shared-types';
import { http } from './http';

export interface CreateAuthorizedContactPayload {
  propertyId: string;
  fullName: string;
  phone: string;
  email?: string;
  relationship: string;
  notes?: string;
  validFrom?: string | null;
  validUntil?: string | null;
}

export const authorizedContactsService = {
  async list(params?: {
    propertyId?: string;
    search?: string;
    isActive?: boolean;
    onlyCurrentlyValid?: boolean;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResponse<AuthorizedContactDto>> {
    const { data } = await http.get<PaginatedResponse<AuthorizedContactDto>>(
      '/authorized-contacts',
      { params },
    );
    return data;
  },

  async create(payload: CreateAuthorizedContactPayload): Promise<AuthorizedContactDto> {
    const { data } = await http.post<AuthorizedContactDto>('/authorized-contacts', payload);
    return data;
  },

  async update(
    id: string,
    payload: Partial<Omit<CreateAuthorizedContactPayload, 'propertyId'>> & { isActive?: boolean },
  ): Promise<AuthorizedContactDto> {
    const { data } = await http.patch<AuthorizedContactDto>(`/authorized-contacts/${id}`, payload);
    return data;
  },

  async toggleStatus(id: string, isActive: boolean): Promise<AuthorizedContactDto> {
    const { data } = await http.patch<AuthorizedContactDto>(`/authorized-contacts/${id}/status`, {
      isActive,
    });
    return data;
  },

  async remove(id: string): Promise<{ message: string }> {
    const { data } = await http.delete<{ message: string }>(`/authorized-contacts/${id}`);
    return data;
  },
};

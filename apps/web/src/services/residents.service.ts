import type {
  PaginatedResponse,
  PropertyResidentDto,
  ResidentRelationship,
} from '@sac/shared-types';
import { http } from './http';

export interface CreateResidentPayload {
  propertyId: string;
  userId: string;
  relationship: ResidentRelationship;
  isPrimary?: boolean;
  canCreateInvitations?: boolean;
  validFrom?: string | null;
  validUntil?: string | null;
}

export const residentsService = {
  async list(params?: {
    propertyId?: string;
    search?: string;
    relationship?: ResidentRelationship;
    isActive?: boolean;
    onlyCurrentlyValid?: boolean;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResponse<PropertyResidentDto>> {
    const { data } = await http.get<PaginatedResponse<PropertyResidentDto>>('/residents', {
      params,
    });
    return data;
  },

  async listByProperty(propertyId: string): Promise<PropertyResidentDto[]> {
    const { data } = await http.get<PropertyResidentDto[]>(`/residents/property/${propertyId}`);
    return data;
  },

  async create(payload: CreateResidentPayload): Promise<PropertyResidentDto> {
    const { data } = await http.post<PropertyResidentDto>('/residents', payload);
    return data;
  },

  async update(
    id: string,
    payload: {
      relationship?: ResidentRelationship;
      isPrimary?: boolean;
      canCreateInvitations?: boolean;
      isActive?: boolean;
      validFrom?: string | null;
      validUntil?: string | null;
    },
  ): Promise<PropertyResidentDto> {
    const { data } = await http.patch<PropertyResidentDto>(`/residents/${id}`, payload);
    return data;
  },

  async toggleStatus(id: string, isActive: boolean): Promise<PropertyResidentDto> {
    const { data } = await http.patch<PropertyResidentDto>(`/residents/${id}/status`, {
      isActive,
    });
    return data;
  },

  async remove(id: string): Promise<{ message: string }> {
    const { data } = await http.delete<{ message: string }>(`/residents/${id}`);
    return data;
  },
};

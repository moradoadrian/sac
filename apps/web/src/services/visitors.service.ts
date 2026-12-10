import type { PaginatedResponse, VisitorDto } from '@sac/shared-types';
import { http } from './http';

export interface CreateVisitorPayload {
  fullName: string;
  phone?: string;
  email?: string;
  documentType?: string;
  documentLast4?: string;
  notes?: string;
}

export interface VisitorDetailDto extends VisitorDto {
  invitations: Array<{
    id: string;
    type: string;
    status: string;
    validFrom: string;
    validUntil: string;
    entriesCount: number;
    maxEntries: number;
    property: { id: string; identifier: string; type: string };
    createdAt: string;
  }>;
}

export const visitorsService = {
  async list(params?: {
    search?: string;
    isActive?: boolean;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResponse<VisitorDto>> {
    const { data } = await http.get<PaginatedResponse<VisitorDto>>('/visitors', { params });
    return data;
  },

  async getOne(id: string): Promise<VisitorDetailDto> {
    const { data } = await http.get<VisitorDetailDto>(`/visitors/${id}`);
    return data;
  },

  async create(payload: CreateVisitorPayload): Promise<VisitorDto> {
    const { data } = await http.post<VisitorDto>('/visitors', payload);
    return data;
  },

  async update(
    id: string,
    payload: Partial<CreateVisitorPayload> & { isActive?: boolean },
  ): Promise<VisitorDto> {
    const { data } = await http.patch<VisitorDto>(`/visitors/${id}`, payload);
    return data;
  },

  async toggleStatus(id: string, isActive: boolean): Promise<VisitorDto> {
    const { data } = await http.patch<VisitorDto>(`/visitors/${id}/status`, { isActive });
    return data;
  },

  async remove(id: string): Promise<{ message: string; visitor: VisitorDto }> {
    const { data } = await http.delete<{ message: string; visitor: VisitorDto }>(`/visitors/${id}`);
    return data;
  },
};

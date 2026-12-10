import type {
  MembershipStatus,
  PaginatedResponse,
  RoleCode,
  UserSummaryDto,
} from '@sac/shared-types';
import { http } from './http';

export interface CreateUserPayload {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  phone?: string;
  residentialId?: string;
  roles?: RoleCode[];
}

export const usersService = {
  async list(params?: {
    search?: string;
    role?: RoleCode;
    isActive?: boolean;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResponse<UserSummaryDto>> {
    const { data } = await http.get<PaginatedResponse<UserSummaryDto>>('/users', { params });
    return data;
  },

  async create(payload: CreateUserPayload): Promise<UserSummaryDto> {
    const { data } = await http.post<UserSummaryDto>('/users', payload);
    return data;
  },

  async update(
    id: string,
    payload: { firstName?: string; lastName?: string; phone?: string },
  ): Promise<UserSummaryDto> {
    const { data } = await http.patch<UserSummaryDto>(`/users/${id}`, payload);
    return data;
  },

  async toggleStatus(id: string, isActive: boolean): Promise<UserSummaryDto> {
    const { data } = await http.patch<UserSummaryDto>(`/users/${id}/status`, { isActive });
    return data;
  },

  async assignMembership(
    id: string,
    payload: { residentialId?: string; roles: RoleCode[]; status?: MembershipStatus },
  ): Promise<UserSummaryDto> {
    const { data } = await http.put<UserSummaryDto>(`/users/${id}/memberships`, payload);
    return data;
  },
};

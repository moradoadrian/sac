import type {
  AccessDeviceDto,
  AccessDeviceStatus,
  AccessDeviceType,
  AccessPointDto,
  AccessPointType,
  PaginatedResponse,
} from '@sac/shared-types';
import { http } from './http';

export interface CreateAccessPointPayload {
  name: string;
  code?: string;
  type: AccessPointType;
  description?: string;
  config?: Record<string, unknown>;
}

export interface UpdateAccessPointPayload {
  name?: string;
  code?: string;
  type?: AccessPointType;
  description?: string | null;
  config?: Record<string, unknown> | null;
}

export interface CreateAccessDevicePayload {
  name: string;
  accessPointId: string;
  deviceType: AccessDeviceType;
  serialNumber?: string;
  operationalStatus?: AccessDeviceStatus;
  config?: Record<string, unknown>;
}

export interface UpdateAccessDevicePayload {
  name?: string;
  deviceType?: AccessDeviceType;
  serialNumber?: string | null;
  operationalStatus?: AccessDeviceStatus;
  lastSeenAt?: string | null;
  config?: Record<string, unknown> | null;
}

export const accessInfrastructureService = {
  async listAccessPoints(params?: {
    includeInactive?: boolean;
    isActive?: boolean;
    type?: AccessPointType;
    search?: string;
  }): Promise<AccessPointDto[]> {
    const { data } = await http.get<AccessPointDto[]>('/access-control/access-points', {
      params,
    });
    return data;
  },

  async getAccessPoint(id: string): Promise<AccessPointDto> {
    const { data } = await http.get<AccessPointDto>(`/access-control/access-points/${id}`);
    return data;
  },

  async listDevicesByAccessPoint(id: string): Promise<AccessDeviceDto[]> {
    const { data } = await http.get<AccessDeviceDto[]>(
      `/access-control/access-points/${id}/devices`,
    );
    return data;
  },

  async createAccessPoint(payload: CreateAccessPointPayload): Promise<AccessPointDto> {
    const { data } = await http.post<AccessPointDto>('/access-control/access-points', payload);
    return data;
  },

  async updateAccessPoint(id: string, payload: UpdateAccessPointPayload): Promise<AccessPointDto> {
    const { data } = await http.patch<AccessPointDto>(
      `/access-control/access-points/${id}`,
      payload,
    );
    return data;
  },

  async toggleAccessPointStatus(id: string, isActive: boolean): Promise<AccessPointDto> {
    const { data } = await http.patch<AccessPointDto>(
      `/access-control/access-points/${id}/status`,
      { isActive },
    );
    return data;
  },

  async listAccessDevices(params?: {
    page?: number;
    limit?: number;
    search?: string;
    accessPointId?: string;
    deviceType?: AccessDeviceType;
    operationalStatus?: AccessDeviceStatus;
    isActive?: boolean;
  }): Promise<PaginatedResponse<AccessDeviceDto>> {
    const { data } = await http.get<PaginatedResponse<AccessDeviceDto>>(
      '/access-control/access-devices',
      { params },
    );
    return data;
  },

  async getAccessDevice(id: string): Promise<AccessDeviceDto> {
    const { data } = await http.get<AccessDeviceDto>(`/access-control/access-devices/${id}`);
    return data;
  },

  async createAccessDevice(payload: CreateAccessDevicePayload): Promise<AccessDeviceDto> {
    const { data } = await http.post<AccessDeviceDto>('/access-control/access-devices', payload);
    return data;
  },

  async updateAccessDevice(
    id: string,
    payload: UpdateAccessDevicePayload,
  ): Promise<AccessDeviceDto> {
    const { data } = await http.patch<AccessDeviceDto>(
      `/access-control/access-devices/${id}`,
      payload,
    );
    return data;
  },

  async reassignAccessDevice(id: string, accessPointId: string): Promise<AccessDeviceDto> {
    const { data } = await http.patch<AccessDeviceDto>(
      `/access-control/access-devices/${id}/reassign`,
      { accessPointId },
    );
    return data;
  },

  async toggleAccessDeviceStatus(id: string, isActive: boolean): Promise<AccessDeviceDto> {
    const { data } = await http.patch<AccessDeviceDto>(
      `/access-control/access-devices/${id}/status`,
      { isActive },
    );
    return data;
  },
};

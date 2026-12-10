import type {
  AccessControlSummaryDto,
  AccessDirection,
  AccessEventDto,
  AccessEventResult,
  AccessMethod,
  AccessPointDto,
  PaginatedResponse,
  QrEntryResponse,
  VehicleType,
} from '@sac/shared-types';
import { http } from './http';
import type { CreateVisitorPayload } from './visitors.service';

export interface RegisterQrEntryPayload {
  token: string;
  accessPointId: string;
  vehicleId?: string;
  licensePlate?: string;
  notes?: string;
}

export interface RegisterExitPayload {
  entryEventId: string;
  accessPointId: string;
  licensePlate?: string;
  notes?: string;
}

export interface RegisterManualEntryPayload {
  accessPointId: string;
  propertyId: string;
  visitorId?: string;
  newVisitor?: CreateVisitorPayload;
  manualJustification: string;
  vehicleId?: string;
  licensePlate?: string;
  vehicleType?: VehicleType;
  vehicleBrand?: string;
  vehicleModel?: string;
  vehicleColor?: string;
  notes?: string;
}

export interface AccessEventsQueryParams {
  page?: number;
  limit?: number;
  search?: string;
  direction?: AccessDirection;
  method?: AccessMethod;
  result?: AccessEventResult;
  propertyId?: string;
  visitorId?: string;
  accessPointId?: string;
  dateFrom?: string;
  dateTo?: string;
  residentialId?: string;
}

export const accessControlService = {
  async listAccessPoints(includeInactive = false): Promise<AccessPointDto[]> {
    const { data } = await http.get<AccessPointDto[]>('/access-control/access-points', {
      params: includeInactive ? { includeInactive: true } : undefined,
    });
    return data;
  },

  async initDefaultAccessPoint(): Promise<{ created: boolean; accessPoints: AccessPointDto[] }> {
    const { data } = await http.post<{ created: boolean; accessPoints: AccessPointDto[] }>(
      '/access-control/access-points/init-default',
      {},
    );
    return data;
  },

  async getGuardSummary(): Promise<AccessControlSummaryDto> {
    const { data } = await http.get<AccessControlSummaryDto>('/access-control/summary');
    return data;
  },

  async getAdminSummary(residentialId?: string): Promise<AccessControlSummaryDto> {
    const { data } = await http.get<AccessControlSummaryDto>('/access-control/admin/summary', {
      params: residentialId ? { residentialId } : undefined,
    });
    return data;
  },

  async listInside(params?: {
    page?: number;
    limit?: number;
    search?: string;
    propertyId?: string;
    accessPointId?: string;
  }): Promise<PaginatedResponse<AccessEventDto>> {
    const { data } = await http.get<PaginatedResponse<AccessEventDto>>('/access-control/inside', {
      params,
    });
    return data;
  },

  async registerQrEntry(payload: RegisterQrEntryPayload): Promise<QrEntryResponse> {
    const { data } = await http.post<QrEntryResponse>('/access-control/entries/qr', payload);
    return data;
  },

  async registerManualEntry(payload: RegisterManualEntryPayload): Promise<AccessEventDto> {
    const { data } = await http.post<AccessEventDto>('/access-control/entries/manual', payload);
    return data;
  },

  async registerExit(payload: RegisterExitPayload): Promise<AccessEventDto> {
    const { data } = await http.post<AccessEventDto>('/access-control/exits', payload);
    return data;
  },

  async listEvents(params?: AccessEventsQueryParams): Promise<PaginatedResponse<AccessEventDto>> {
    const { data } = await http.get<PaginatedResponse<AccessEventDto>>('/access-control/events', {
      params,
    });
    return data;
  },

  async listAdminEvents(
    params?: AccessEventsQueryParams,
  ): Promise<PaginatedResponse<AccessEventDto>> {
    const { data } = await http.get<PaginatedResponse<AccessEventDto>>(
      '/access-control/admin/events',
      { params },
    );
    return data;
  },

  async getEvent(id: string): Promise<AccessEventDto> {
    const { data } = await http.get<AccessEventDto>(`/access-control/events/${id}`);
    return data;
  },

  async listMyHistory(params?: {
    page?: number;
    limit?: number;
    search?: string;
    propertyId?: string;
    direction?: AccessDirection;
    method?: AccessMethod;
    dateFrom?: string;
    dateTo?: string;
  }): Promise<PaginatedResponse<AccessEventDto>> {
    const { data } = await http.get<PaginatedResponse<AccessEventDto>>(
      '/access-control/my-history',
      { params },
    );
    return data;
  },
};

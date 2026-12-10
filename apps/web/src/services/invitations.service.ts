import type {
  InvitationDto,
  InvitationQrMetaResponse,
  InvitationStatus,
  InvitationType,
  InvitationWithQrResponse,
  PaginatedResponse,
  ValidateInvitationResponse,
  VehicleType,
} from '@sac/shared-types';
import { http } from './http';
import type { CreateVisitorPayload } from './visitors.service';

export interface CreateInvitationPayload {
  propertyId: string;
  visitorId?: string;
  newVisitor?: CreateVisitorPayload;
  residentUserId?: string;
  type: InvitationType;
  validFrom: string;
  validUntil: string;
  maxEntries?: number;
  companionsCount?: number;
  purpose?: string;
  notes?: string;
  vehicle?: {
    licensePlate: string;
    vehicleType?: VehicleType;
    brand?: string;
    model?: string;
    color?: string;
  };
}

export const invitationsService = {
  async list(params?: {
    search?: string;
    status?: InvitationStatus;
    type?: InvitationType;
    propertyId?: string;
    visitorId?: string;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResponse<InvitationDto>> {
    const { data } = await http.get<PaginatedResponse<InvitationDto>>('/invitations', { params });
    return data;
  },

  async create(payload: CreateInvitationPayload): Promise<InvitationWithQrResponse> {
    const { data } = await http.post<InvitationWithQrResponse>('/invitations', payload);
    return data;
  },

  async getQrMeta(id: string): Promise<InvitationQrMetaResponse> {
    const { data } = await http.get<InvitationQrMetaResponse>(`/invitations/${id}/qr`);
    return data;
  },

  async regenerateQr(id: string): Promise<InvitationWithQrResponse> {
    const { data } = await http.post<InvitationWithQrResponse>(`/invitations/${id}/regenerate-qr`);
    return data;
  },

  async revoke(id: string, reason?: string): Promise<InvitationDto> {
    const { data } = await http.post<InvitationDto>(`/invitations/${id}/revoke`, { reason });
    return data;
  },

  async validateQr(token: string, consume = true): Promise<ValidateInvitationResponse> {
    const { data } = await http.post<ValidateInvitationResponse>('/invitations/validate', {
      token,
      consume,
    });
    return data;
  },
};

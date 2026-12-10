import type {
  NotificationDto,
  NotificationType,
  PaginatedResponse,
} from '@sac/shared-types';
import { http } from './http';

export interface NotificationsPageResponse extends PaginatedResponse<NotificationDto> {
  unreadCount: number;
}

export const notificationsService = {
  async list(params?: {
    page?: number;
    limit?: number;
    unreadOnly?: boolean;
    type?: NotificationType;
  }): Promise<NotificationsPageResponse> {
    const { data } = await http.get<NotificationsPageResponse>('/notifications', { params });
    return data;
  },

  async getUnreadCount(): Promise<{ unreadCount: number }> {
    const { data } = await http.get<{ unreadCount: number }>('/notifications/unread-count');
    return data;
  },

  async markAsRead(id: string): Promise<NotificationDto> {
    const { data } = await http.patch<NotificationDto>(`/notifications/${id}/read`, {});
    return data;
  },

  async markAllAsRead(): Promise<{ updatedCount: number; unreadCount: number }> {
    const { data } = await http.patch<{ updatedCount: number; unreadCount: number }>(
      '/notifications/read-all',
      {},
    );
    return data;
  },
};

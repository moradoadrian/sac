import { defineStore } from 'pinia';
import { ref } from 'vue';
import type {
  NotificationDto,
  RealtimeNotificationsReadPayload,
} from '@sac/shared-types';
import { notificationsService } from '@/services/notifications.service';
import { extractApiError } from '@/services/http';

export const useNotificationsStore = defineStore('notifications', () => {
  const recentItems = ref<NotificationDto[]>([]);
  const unreadCount = ref(0);
  const loading = ref(false);
  const error = ref('');

  async function fetchRecent(limit = 10): Promise<void> {
    loading.value = true;
    error.value = '';
    try {
      const res = await notificationsService.list({ page: 1, limit });
      recentItems.value = res.items;
      unreadCount.value = res.unreadCount;
    } catch (err) {
      error.value = extractApiError(err, 'No se pudieron cargar las notificaciones');
    } finally {
      loading.value = false;
    }
  }

  async function fetchUnreadCount(): Promise<void> {
    try {
      const res = await notificationsService.getUnreadCount();
      unreadCount.value = res.unreadCount;
    } catch {
      // Silencioso para polling/handshake inicial
    }
  }

  async function markAsRead(id: string): Promise<void> {
    const updated = await notificationsService.markAsRead(id);
    const idx = recentItems.value.findIndex((n) => n.id === id);
    if (idx !== -1) {
      const wasUnread = !recentItems.value[idx].isRead;
      recentItems.value[idx] = updated;
      if (wasUnread && unreadCount.value > 0) {
        unreadCount.value -= 1;
      }
    } else if (unreadCount.value > 0) {
      unreadCount.value -= 1;
    }
  }

  async function markAllAsRead(): Promise<void> {
    await notificationsService.markAllAsRead();
    const nowIso = new Date().toISOString();
    recentItems.value = recentItems.value.map((n) => ({
      ...n,
      isRead: true,
      readAt: n.readAt ?? nowIso,
    }));
    unreadCount.value = 0;
  }

  function applyRealtimeCreated(notification: NotificationDto): void {
    const exists = recentItems.value.some((n) => n.id === notification.id);
    if (!exists) {
      recentItems.value = [notification, ...recentItems.value].slice(0, 20);
      if (!notification.isRead) {
        unreadCount.value += 1;
      }
    }
  }

  function applyRealtimeRead(payload: RealtimeNotificationsReadPayload): void {
    unreadCount.value = payload.unreadCount;
    if (payload.all) {
      recentItems.value = recentItems.value.map((n) => ({
        ...n,
        isRead: true,
        readAt: n.readAt ?? payload.readAt,
      }));
    } else if (payload.notificationId) {
      const target = recentItems.value.find((n) => n.id === payload.notificationId);
      if (target) {
        target.isRead = true;
        target.readAt = payload.readAt;
      }
    }
  }

  function reset(): void {
    recentItems.value = [];
    unreadCount.value = 0;
    error.value = '';
    loading.value = false;
  }

  return {
    recentItems,
    unreadCount,
    loading,
    error,
    fetchRecent,
    fetchUnreadCount,
    markAsRead,
    markAllAsRead,
    applyRealtimeCreated,
    applyRealtimeRead,
    reset,
  };
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { NotificationType, type NotificationDto } from '@sac/shared-types';
import { useNotificationsStore } from '@/stores/notifications.store';
import { notificationsService } from '@/services/notifications.service';

vi.mock('@/services/notifications.service', () => ({
  notificationsService: {
    list: vi.fn(),
    getUnreadCount: vi.fn(),
    markAsRead: vi.fn(),
    markAllAsRead: vi.fn(),
  },
}));

describe('useNotificationsStore', () => {
  const sampleNotif: NotificationDto = {
    id: 'n-1',
    residentialId: 'res-1',
    userId: 'user-1',
    propertyId: 'prop-1',
    accessEventId: 'evt-1',
    type: NotificationType.VISITOR_ARRIVED,
    title: 'Visitante ingresó al residencial',
    message: 'Carlos ingresó a Casa A-1 mediante código QR.',
    isRead: false,
    readAt: null,
    metadata: null,
    property: { id: 'prop-1', identifier: 'Casa A-1' },
    createdAt: new Date().toISOString(),
  };

  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
  });

  it('fetches recent notifications, updates unread count and marks as read', async () => {
    vi.mocked(notificationsService.list).mockResolvedValueOnce({
      items: [sampleNotif],
      total: 1,
      unreadCount: 1,
      page: 1,
      limit: 10,
      totalPages: 1,
    });
    vi.mocked(notificationsService.markAsRead).mockResolvedValueOnce({
      ...sampleNotif,
      isRead: true,
      readAt: new Date().toISOString(),
    });

    const store = useNotificationsStore();
    await store.fetchRecent();
    expect(store.unreadCount).toBe(1);
    expect(store.recentItems).toHaveLength(1);

    await store.markAsRead('n-1');
    expect(store.unreadCount).toBe(0);
    expect(store.recentItems[0].isRead).toBe(true);
  });

  it('applies live realtime created and read events without duplicates', () => {
    const store = useNotificationsStore();
    store.applyRealtimeCreated(sampleNotif);
    store.applyRealtimeCreated(sampleNotif); // deduplicado
    expect(store.recentItems).toHaveLength(1);
    expect(store.unreadCount).toBe(1);

    store.applyRealtimeRead({
      notificationId: 'n-1',
      all: false,
      unreadCount: 0,
      readAt: new Date().toISOString(),
    });
    expect(store.unreadCount).toBe(0);
    expect(store.recentItems[0].isRead).toBe(true);
  });
});

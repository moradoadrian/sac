import type {
  PushSubscriptionDto,
  WebPushPublicConfigDto,
} from '@sac/shared-types';
import { http } from './http';

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isWebPushSupported()) return 'unsupported';
  return Notification.permission;
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const output = new Uint8Array(new ArrayBuffer(rawData.length));
  for (let i = 0; i < rawData.length; i += 1) {
    output[i] = rawData.charCodeAt(i);
  }
  return output;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) return '';
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export const pushService = {
  async getPublicConfig(): Promise<WebPushPublicConfigDto> {
    const { data } = await http.get<WebPushPublicConfigDto>('/push/config');
    return data;
  },

  async listSubscriptions(): Promise<PushSubscriptionDto[]> {
    const { data } = await http.get<PushSubscriptionDto[]>('/push/subscriptions');
    return data;
  },

  async registerSubscription(payload: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
    userAgent?: string;
  }): Promise<PushSubscriptionDto> {
    const { data } = await http.post<PushSubscriptionDto>('/push/subscriptions', payload);
    return data;
  },

  async revokeSubscription(id: string): Promise<{ revoked: true; id: string }> {
    const { data } = await http.delete<{ revoked: true; id: string }>(`/push/subscriptions/${id}`);
    return data;
  },

  async revokeByEndpoint(endpoint: string): Promise<{ revoked: true; id: string }> {
    const { data } = await http.post<{ revoked: true; id: string }>(
      '/push/subscriptions/revoke-endpoint',
      { endpoint },
    );
    return data;
  },

  async getCurrentBrowserSubscription(): Promise<globalThis.PushSubscription | null> {
    if (!isWebPushSupported()) return null;
    const registration = await navigator.serviceWorker.ready;
    return registration.pushManager.getSubscription();
  },

  async subscribeCurrentDevice(vapidPublicKey: string): Promise<PushSubscriptionDto> {
    if (!isWebPushSupported()) {
      throw new Error('Este navegador no admite notificaciones Web Push');
    }

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      throw new Error(
        permission === 'denied'
          ? 'El permiso de notificaciones fue bloqueado en este navegador'
          : 'No se concedió el permiso para recibir notificaciones',
      );
    }

    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      });
    }

    const json = subscription.toJSON();
    const p256dh = json.keys?.p256dh || arrayBufferToBase64Url(subscription.getKey('p256dh'));
    const auth = json.keys?.auth || arrayBufferToBase64Url(subscription.getKey('auth'));

    if (!subscription.endpoint || !p256dh || !auth) {
      throw new Error('No se pudieron obtener las claves criptográficas de suscripción Push');
    }

    return this.registerSubscription({
      endpoint: subscription.endpoint,
      keys: { p256dh, auth },
      userAgent: navigator.userAgent?.slice(0, 255),
    });
  },

  async unsubscribeCurrentDevice(): Promise<void> {
    const sub = await this.getCurrentBrowserSubscription();
    if (!sub) return;
    try {
      await this.revokeByEndpoint(sub.endpoint);
    } catch {
      // Continuar con desuscripción local aunque ya estuviera revocada en servidor
    }
    await sub.unsubscribe();
  },
};

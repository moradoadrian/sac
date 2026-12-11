/* eslint-disable no-restricted-globals */
/**
 * SAC — Manejadores Web Push integrados en el único Service Worker de Vite PWA
 * mediante `workbox.importScripts: ['/push-sw-handlers.js']`.
 *
 * Seguridad:
 * - Nunca almacena ni lee tokens QR ni credenciales.
 * - Valida que la URL de destino al pulsar sea una ruta interna relativa (`/ruta`).
 */

function resolveSafeInternalUrl(candidate) {
  if (typeof candidate === 'string' && /^\/(?!\/)/.test(candidate)) {
    return candidate;
  }
  return '/notifications';
}

self.addEventListener('push', (event) => {
  let payload = {
    title: 'SAC — Alerta residencial',
    body: 'Tienes una nueva notificación de control de acceso.',
    tag: 'sac-notification',
    url: '/notifications',
    notificationId: null,
    type: 'SYSTEM',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = {
        title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title : payload.title,
        body: typeof parsed.body === 'string' && parsed.body.trim() ? parsed.body : payload.body,
        tag: typeof parsed.tag === 'string' && parsed.tag.trim() ? parsed.tag : payload.tag,
        url: resolveSafeInternalUrl(parsed.url),
        notificationId: parsed.notificationId || null,
        type: parsed.type || 'SYSTEM',
      };
    } catch {
      const text = event.data.text();
      if (text && text.trim()) {
        payload.body = text.trim().slice(0, 300);
      }
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: payload.tag,
      renotify: false,
      data: {
        url: payload.url,
        notificationId: payload.notificationId,
        type: payload.type,
      },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const targetPath = resolveSafeInternalUrl(event.notification?.data?.url);
  const targetFullUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if (client.url.startsWith(self.location.origin)) {
            if ('navigate' in client && typeof client.navigate === 'function') {
              return client.navigate(targetFullUrl).then((navigated) => (navigated || client).focus());
            }
            return client.focus();
          }
        }
        return self.clients.openWindow(targetFullUrl);
      })
      .catch(() => self.clients.openWindow('/notifications')),
  );
});

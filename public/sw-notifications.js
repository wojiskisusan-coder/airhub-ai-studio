/* AirHub Service Worker Push & Notification Handler (PWA + Web) */

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    const text = event.data ? event.data.text() : '';
    payload = { title: 'AirHub', body: text || 'New encrypted update' };
  }

  const title = payload.title || 'AirHub';
  const options = {
    body: payload.body || 'New encrypted message',
    icon: payload.icon || '/pwa-192x192.png',
    badge: payload.badge || '/pwa-192x192.png',
    tag: payload.tag || 'airhub-message',
    renotify: Boolean(payload.renotify ?? true),
    requireInteraction: Boolean(payload.requireInteraction ?? false),
    vibrate: Array.isArray(payload.vibrate) ? payload.vibrate : [160, 80, 160],
    silent: Boolean(payload.silent ?? false),
    data: payload.data || { url: '/' },
    actions: Array.isArray(payload.actions) ? payload.actions : undefined,
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'SHOW_NOTIFICATION' && msg.title) {
    event.waitUntil(
      self.registration.showNotification(msg.title, msg.options || {
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
      })
    );
  } else if (msg.type === 'CLEAR_NOTIFICATIONS_BY_TAG' && msg.tag) {
    event.waitUntil(
      self.registration.getNotifications({ tag: msg.tag }).then((list) => {
        for (const n of list) n.close();
      })
    );
  }
});

self.addEventListener('notificationclick', (event) => {
  const notification = event.notification;
  const data = (notification && notification.data) || {};
  const action = event.action || '';
  notification.close();

  const params = new URLSearchParams();
  if (data.peerUid) params.set('chat', data.peerUid);
  if (data.groupId) params.set('group', data.groupId);
  if (data.section) params.set('section', data.section);
  if (data.callId) params.set('callId', data.callId);
  const query = params.toString();
  const targetPath = data.url || (query ? `/?${query}` : '/');

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          try {
            const clientUrl = new URL(client.url);
            if (clientUrl.origin === self.location.origin) {
              client.postMessage({
                type: 'AIRHUB_NOTIFICATION_CLICK',
                data,
                action,
              });
              if ('focus' in client) {
                return client.focus();
              }
            }
          } catch {
            // continue checking other clients
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetPath);
        }
        return undefined;
      })
  );
});

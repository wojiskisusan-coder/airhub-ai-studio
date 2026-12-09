/* AirHub Unified Service Worker Push, FCM, Wake & Notification Handler (PWA + Web) */

const wakeChannel =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('airhub-wake') : null;

const RECENT_EVENT_TTL_MS = 120_000;
const recentEventMap = new Map();

function markEventSeen(eventId) {
  if (!eventId) return false;
  const now = Date.now();
  for (const [k, ts] of recentEventMap.entries()) {
    if (now - ts > RECENT_EVENT_TTL_MS) {
      recentEventMap.delete(k);
    }
  }
  const prev = recentEventMap.get(eventId);
  if (typeof prev === 'number' && now - prev < RECENT_EVENT_TTL_MS) {
    return true;
  }
  recentEventMap.set(eventId, now);
  return false;
}

function broadcastWakeAlert(data) {
  if (wakeChannel) {
    try {
      wakeChannel.postMessage({ type: 'AIRHUB_WAKE_ALERT', data, ts: Date.now() });
    } catch {
      // ignore
    }
  }
  return self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((clientList) => {
      for (const client of clientList) {
        try {
          client.postMessage({ type: 'AIRHUB_WAKE_ALERT', data, ts: Date.now() });
        } catch {
          // ignore
        }
      }
      return clientList;
    });
}

function parseBooleanish(val, fallback) {
  if (typeof val === 'boolean') return val;
  if (val === 'true') return true;
  if (val === 'false') return false;
  return fallback;
}

function normalizePushPayload(raw) {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const notif = obj.notification && typeof obj.notification === 'object' ? obj.notification : {};
  const data = obj.data && typeof obj.data === 'object' ? obj.data : {};

  const kind = data.kind || obj.kind || 'message';
  const eventType = data.eventType || obj.eventType || (kind === 'call' ? 'call:ringing' : 'msg:new');
  const callId = data.callId || obj.callId || '';
  const eventId =
    data.eventId ||
    obj.eventId ||
    obj.fcmMessageId ||
    (callId ? `${eventType}:${callId}` : data.messageId ? `msg:${data.messageId}` : '');

  const isCall = kind === 'call' && eventType === 'call:ringing';
  const defaultTag = callId
    ? `airhub-call-${callId}`
    : data.groupId
    ? `airhub-grp-${data.groupId}`
    : data.peerUid
    ? `airhub-msg-${data.peerUid}`
    : isCall
    ? 'airhub-call'
    : 'airhub-message';

  const title =
    obj.title ||
    notif.title ||
    data.title ||
    (isCall
      ? `Incoming ${data.mode === 'video' ? 'Video' : 'Voice'} Call`
      : 'AirHub');

  const body =
    obj.body ||
    notif.body ||
    data.body ||
    (isCall
      ? `${data.callerName || 'Someone'} is calling you on AirHub`
      : 'New encrypted message');

  const expiresAtMs = data.expiresAtMs ? Number(data.expiresAtMs) : 0;
  const silent = parseBooleanish(obj.silent ?? notif.silent ?? data.silent, false);
  const renotify = parseBooleanish(obj.renotify ?? data.renotify, true);
  const requireInteraction = parseBooleanish(
    obj.requireInteraction ?? data.requireInteraction,
    isCall
  );

  let vibrate = Array.isArray(obj.vibrate) ? obj.vibrate : undefined;
  if (!vibrate && !silent) {
    vibrate = isCall ? [500, 250, 500, 250, 500] : [180, 70, 180];
  }

  let actions = Array.isArray(obj.actions) ? obj.actions : undefined;
  if (!actions && isCall) {
    actions = [
      { action: 'answer', title: 'Answer' },
      { action: 'decline', title: 'Decline' },
    ];
  }

  const resolvedChatUrl = data.groupId
    ? `/?group=${encodeURIComponent(data.groupId)}`
    : data.peerUid
    ? `/?chatId=${encodeURIComponent(data.peerUid)}`
    : data.chatId
    ? `/?chatId=${encodeURIComponent(data.chatId)}`
    : '/';

  const normalizedData = {
    ...data,
    kind,
    eventType,
    eventId: eventId || undefined,
    messageId: data.messageId || obj.messageId || undefined,
    callId: callId || undefined,
    expiresAtMs: expiresAtMs || undefined,
    url:
      data.url ||
      (callId
        ? `/?callId=${encodeURIComponent(callId)}`
        : resolvedChatUrl),
  };

  return {
    eventId,
    eventType,
    isCall,
    callId,
    expiresAtMs,
    title,
    options: {
      body,
      icon: obj.icon || notif.icon || '/pwa-192x192.png',
      badge: obj.badge || notif.badge || '/pwa-192x192.png',
      tag: obj.tag || notif.tag || data.tag || defaultTag,
      renotify,
      requireInteraction,
      silent,
      vibrate,
      data: normalizedData,
      actions,
    },
  };
}

async function closeNotificationsByTag(tag) {
  if (!tag) return;
  try {
    const list = await self.registration.getNotifications({ tag });
    for (const n of list) {
      n.close();
    }
  } catch {
    // ignore
  }
}

async function getWindowClientsState() {
  const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const visibleClients = clientList.filter(
    (c) => c.visibilityState === 'visible' || c.focused === true
  );
  return { clientList, visibleClients };
}

self.addEventListener('push', (event) => {
  let rawPayload = {};
  try {
    rawPayload = event.data ? event.data.json() : {};
  } catch {
    const text = event.data ? event.data.text() : '';
    rawPayload = { title: 'AirHub', body: text || 'New encrypted message' };
  }

  const normalized = normalizePushPayload(rawPayload);

  event.waitUntil(
    (async () => {
      // Handle call cancellation / expiration / missed call cleanup in background
      if (
        normalized.eventType === 'call:cancelled' ||
        normalized.eventType === 'call:ended' ||
        normalized.eventType === 'call:expired' ||
        normalized.eventType === 'call:missed'
      ) {
        if (normalized.callId) {
          await closeNotificationsByTag(`airhub-call-${normalized.callId}`);
        }
        await closeNotificationsByTag(normalized.options.tag);

        const { clientList } = await getWindowClientsState();
        for (const client of clientList) {
          try {
            client.postMessage({
              type: 'AIRHUB_CALL_TERMINATED',
              callId: normalized.callId,
              eventType: normalized.eventType,
            });
          } catch {
            // ignore
          }
        }

        // Optionally show a quiet missed-call banner if app is backgrounded
        if (normalized.eventType === 'call:missed' && !markEventSeen(normalized.eventId)) {
          const { visibleClients } = await getWindowClientsState();
          if (visibleClients.length === 0) {
            await self.registration.showNotification('Missed Call · AirHub', {
              body: normalized.options.body || 'Tap to view call history',
              icon: '/pwa-192x192.png',
              badge: '/pwa-192x192.png',
              tag: 'airhub-missed-call-daily',
              renotify: true,
              vibrate: normalized.options.silent ? undefined : [180, 80, 180],
              silent: normalized.options.silent,
              data: {
                kind: 'missed-call',
                section: 'calls',
                callId: normalized.callId,
                url: '/?section=calls',
              },
            });
          }
        }
        return;
      }

      // Drop stale ringing call pushes that already expired
      if (normalized.isCall && normalized.expiresAtMs && normalized.expiresAtMs < Date.now()) {
        return;
      }

      // Deduplicate identical push events
      if (normalized.eventId && markEventSeen(normalized.eventId)) {
        return;
      }

      const { clientList, visibleClients } = await getWindowClientsState();
      const hasFocusedVisibleWindow = visibleClients.length > 0;

      // Notify open foreground windows so they can sync/ring cleanly without duplicating OS alerts
      for (const client of clientList) {
        try {
          client.postMessage({
            type: 'AIRHUB_PUSH_RECEIVED',
            foreground: client.visibilityState === 'visible',
            data: normalized.options.data,
            payload: normalized.options.data,
          });
        } catch {
          // ignore
        }
      }

      // Always display OS notification when no focused/visible client exists (closed / locked / backgrounded)
      if (!hasFocusedVisibleWindow) {
        await Promise.all([
          self.registration.showNotification(normalized.title, normalized.options),
          broadcastWakeAlert(normalized.options.data),
        ]);
      } else {
        await broadcastWakeAlert(normalized.options.data);
      }
    })()
  );
});

self.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'SHOW_NOTIFICATION' && msg.title) {
    event.waitUntil(
      self.registration.showNotification(
        msg.title,
        msg.options || {
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          vibrate: [160, 70, 160],
        }
      )
    );
  } else if (msg.type === 'CLEAR_NOTIFICATIONS_BY_TAG' && msg.tag) {
    event.waitUntil(closeNotificationsByTag(msg.tag));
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
  if (action) params.set('action', action);
  const query = params.toString();
  const targetPath = query ? `/?${query}` : data.url || '/';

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
              // For decline from shade while tab already exists, let client handle silently unless user tapped Answer/body
              if (action !== 'decline' && 'focus' in client) {
                return client.focus();
              }
              if (action === 'decline') {
                return undefined;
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

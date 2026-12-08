import type { User } from 'firebase/auth';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  deleteToken,
  getMessaging,
  getToken,
  isSupported as isFcmSupported,
  Messaging,
  MessagePayload,
  onMessage,
} from 'firebase/messaging';
import { PushTokenDoc } from '../types/chat';
import {
  app,
  auth,
  BLUEPRINT_LIMITS,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import { getRelayHttpUrl } from './relayConfig';

const DEVICE_TOKEN_ID_KEY = 'airhub_device_push_token_id';
const LAST_SYNC_HASH_KEY = 'airhub_last_push_sync_hash';
const LAST_REFRESH_AT_KEY = 'airhub_last_push_refresh_at';
const TOKEN_REFRESH_INTERVAL_MS = 12 * 60 * 60 * 1000;

export interface PushDiagnostics {
  permission: NotificationPermission | 'unsupported';
  serviceWorkerReady: boolean;
  fcmSupported: boolean;
  hasFcmVapidKey: boolean;
  fcmTokenActive: boolean;
  webPushActive: boolean;
  standalonePwa: boolean;
  deviceTokenId: string;
  lastError: string | null;
}

export interface IncomingForegroundPush {
  kind: 'message' | 'group-message' | 'call' | 'missed-call' | 'cycle';
  eventType: string;
  eventId?: string;
  callId?: string;
  peerUid?: string;
  groupId?: string;
  mode?: 'audio' | 'video';
  expiresAtMs?: number;
  title?: string;
  body?: string;
}

let cachedMessaging: Messaging | null = null;
let unsubscribeOnMessage: (() => void) | null = null;
let lastDiagnostics: PushDiagnostics = {
  permission:
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported',
  serviceWorkerReady: false,
  fcmSupported: false,
  hasFcmVapidKey: Boolean(import.meta.env.VITE_FIREBASE_VAPID_KEY),
  fcmTokenActive: false,
  webPushActive: false,
  standalonePwa:
    typeof window !== 'undefined' &&
    Boolean(
      window.matchMedia?.('(display-mode: standalone)').matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone
    ),
  deviceTokenId: '',
  lastError: null,
};

export function getOrCreateDeviceTokenId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_TOKEN_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const created = `dev_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    localStorage.setItem(DEVICE_TOKEN_ID_KEY, created);
    return created;
  } catch {
    return `dev_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  }
}

function getPlatformLabel(): string {
  if (typeof navigator === 'undefined') return 'web';
  const ua = navigator.userAgent || '';
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  const os = /Android/i.test(ua)
    ? 'android'
    : /iPhone|iPad|iPod/i.test(ua)
    ? 'ios'
    : /Windows/i.test(ua)
    ? 'windows'
    : /Mac/i.test(ua)
    ? 'macos'
    : 'linux';
  return `${os}-${isStandalone ? 'pwa' : 'browser'}`.slice(0, BLUEPRINT_LIMITS.PLATFORM_MAX);
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function getReadyServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    if (reg) return reg;
    const ready = await Promise.race<ServiceWorkerRegistration | null>([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1500)),
    ]);
    return ready;
  } catch {
    return null;
  }
}

async function resolveMessagingInstance(): Promise<Messaging | null> {
  try {
    const supported = await isFcmSupported();
    lastDiagnostics.fcmSupported = supported;
    if (!supported) return null;
    if (!cachedMessaging) {
      cachedMessaging = getMessaging(app);
    }
    return cachedMessaging;
  } catch {
    lastDiagnostics.fcmSupported = false;
    return null;
  }
}

async function fetchServerWebPushVapidKey(): Promise<string | null> {
  try {
    const res = await fetch(getRelayHttpUrl('/api/push/vapid-public-key'), {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) return null;
    const data = (await res.json()) as { publicKey?: string };
    return data.publicKey && data.publicKey.length > 20 ? data.publicKey : null;
  } catch {
    return null;
  }
}

async function persistPushTokenToFirestore(
  user: User,
  tokenId: string,
  payload: {
    tokenType: PushTokenDoc['tokenType'];
    fcmToken?: string;
    webPushEndpoint?: string;
    webPushP256dh?: string;
    webPushAuth?: string;
    permissionState: NotificationPermission | 'unsupported';
  }
): Promise<void> {
  const path = `users/${user.uid}/pushTokens/${tokenId}`;
  const ref = doc(db, 'users', user.uid, 'pushTokens', tokenId);
  const platform = getPlatformLabel();

  const updateFields: Record<string, unknown> = {
    tokenType: payload.tokenType,
    platform,
    permissionState: payload.permissionState,
    updatedAt: serverTimestamp(),
  };
  if (payload.fcmToken) {
    updateFields.fcmToken = payload.fcmToken.slice(0, BLUEPRINT_LIMITS.FCM_TOKEN_MAX);
  }
  if (payload.webPushEndpoint) {
    updateFields.webPushEndpoint = payload.webPushEndpoint.slice(0, BLUEPRINT_LIMITS.WEBPUSH_ENDPOINT_MAX);
  }
  if (payload.webPushP256dh) {
    updateFields.webPushP256dh = payload.webPushP256dh.slice(0, 256);
  }
  if (payload.webPushAuth) {
    updateFields.webPushAuth = payload.webPushAuth.slice(0, 128);
  }

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, updateFields);
    } else {
      await setDoc(ref, {
        id: tokenId,
        uid: user.uid,
        ...updateFields,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

async function registerPushTokenWithRelay(
  user: User,
  tokenId: string,
  payload: {
    tokenType: PushTokenDoc['tokenType'];
    fcmToken?: string;
    webPushSubscription?: PushSubscriptionJSON;
    platform: string;
  }
): Promise<void> {
  try {
    const idToken = await user.getIdToken();
    await fetch(getRelayHttpUrl('/api/push/register'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        tokenId,
        tokenType: payload.tokenType,
        fcmToken: payload.fcmToken,
        webPushSubscription: payload.webPushSubscription,
        platform: payload.platform,
      }),
    });
  } catch {
    // Non-blocking if static host without backend relay
  }
}

function parseFcmForegroundPayload(raw: MessagePayload): IncomingForegroundPush {
  const data = raw.data || {};
  const kind = (data.kind as IncomingForegroundPush['kind']) || 'message';
  return {
    kind,
    eventType: data.eventType || (kind === 'call' ? 'call:ringing' : 'msg:new'),
    eventId: data.eventId || raw.messageId,
    callId: data.callId,
    peerUid: data.peerUid,
    groupId: data.groupId,
    mode: data.mode === 'video' ? 'video' : 'audio',
    expiresAtMs: data.expiresAtMs ? Number(data.expiresAtMs) : undefined,
    title: raw.notification?.title || data.title,
    body: raw.notification?.body || data.body,
  };
}

export async function syncPushSubscription(params: {
  user: User;
  forceRefresh?: boolean;
  onForegroundPush?: (payload: IncomingForegroundPush) => void;
}): Promise<PushDiagnostics> {
  const { user, forceRefresh = false, onForegroundPush } = params;
  const deviceTokenId = getOrCreateDeviceTokenId();
  const permission: NotificationPermission | 'unsupported' =
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported';

  lastDiagnostics = {
    ...lastDiagnostics,
    permission,
    deviceTokenId,
    hasFcmVapidKey: Boolean(import.meta.env.VITE_FIREBASE_VAPID_KEY),
    lastError: null,
  };

  if (permission !== 'granted') {
    return lastDiagnostics;
  }

  const swReg = await getReadyServiceWorker();
  lastDiagnostics.serviceWorkerReady = Boolean(swReg);
  if (!swReg) {
    lastDiagnostics.lastError = 'Service Worker registration not ready';
    return lastDiagnostics;
  }

  try {
    const lastRefresh = Number(localStorage.getItem(LAST_REFRESH_AT_KEY) || '0');
    const needsPeriodicRefresh =
      forceRefresh || !lastRefresh || Date.now() - lastRefresh > TOKEN_REFRESH_INTERVAL_MS;

    let fcmToken: string | undefined;
    const messaging = await resolveMessagingInstance();
    if (messaging) {
      if (onForegroundPush) {
        unsubscribeOnMessage?.();
        unsubscribeOnMessage = onMessage(messaging, (payload) => {
          onForegroundPush(parseFcmForegroundPayload(payload));
        });
      }

      const fcmVapidKey = (import.meta.env.VITE_FIREBASE_VAPID_KEY || '').trim();
      if (fcmVapidKey) {
        try {
          if (needsPeriodicRefresh && forceRefresh) {
            await deleteToken(messaging).catch(() => false);
          }
          const token = await getToken(messaging, {
            vapidKey: fcmVapidKey,
            serviceWorkerRegistration: swReg,
          });
          if (token) {
            fcmToken = token;
            lastDiagnostics.fcmTokenActive = true;
          }
        } catch (err) {
          lastDiagnostics.lastError =
            err instanceof Error ? err.message : 'Unable to obtain FCM token';
        }
      }
    }

    // Standard Web Push VAPID fallback / companion subscription
    let webPushJson: PushSubscriptionJSON | undefined;
    if ('pushManager' in swReg) {
      try {
        let sub = await swReg.pushManager.getSubscription();
        if (!sub) {
          const vapidPub = await fetchServerWebPushVapidKey();
          if (vapidPub) {
            sub = await swReg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: urlBase64ToUint8Array(vapidPub),
            });
          }
        }
        if (sub) {
          webPushJson = sub.toJSON();
          lastDiagnostics.webPushActive = Boolean(webPushJson.endpoint);
        }
      } catch (err) {
        if (!lastDiagnostics.lastError) {
          lastDiagnostics.lastError =
            err instanceof Error ? err.message : 'Web Push subscription unavailable';
        }
      }
    }

    if (!fcmToken && !webPushJson?.endpoint) {
      return lastDiagnostics;
    }

    const tokenType: PushTokenDoc['tokenType'] =
      fcmToken && webPushJson?.endpoint ? 'hybrid' : fcmToken ? 'fcm' : 'webpush';

    const syncHash = JSON.stringify({
      uid: user.uid,
      tokenType,
      fcmToken,
      endpoint: webPushJson?.endpoint,
    });
    const prevHash = localStorage.getItem(LAST_SYNC_HASH_KEY);

    if (needsPeriodicRefresh || syncHash !== prevHash) {
      await persistPushTokenToFirestore(user, deviceTokenId, {
        tokenType,
        fcmToken,
        webPushEndpoint: webPushJson?.endpoint,
        webPushP256dh: webPushJson?.keys?.p256dh,
        webPushAuth: webPushJson?.keys?.auth,
        permissionState: permission,
      });

      await registerPushTokenWithRelay(user, deviceTokenId, {
        tokenType,
        fcmToken,
        webPushSubscription: webPushJson,
        platform: getPlatformLabel(),
      });

      localStorage.setItem(LAST_SYNC_HASH_KEY, syncHash);
      localStorage.setItem(LAST_REFRESH_AT_KEY, String(Date.now()));
    }
  } catch (err) {
    lastDiagnostics.lastError = err instanceof Error ? err.message : 'Push setup failed';
  }

  return lastDiagnostics;
}

export async function cleanupPushTokensOnSignOut(user: User | null): Promise<void> {
  unsubscribeOnMessage?.();
  unsubscribeOnMessage = null;

  const deviceTokenId = getOrCreateDeviceTokenId();
  try {
    localStorage.removeItem(LAST_SYNC_HASH_KEY);
    localStorage.removeItem(LAST_REFRESH_AT_KEY);
  } catch {
    // ignore
  }

  if (user) {
    try {
      const idToken = await user.getIdToken();
      await fetch(getRelayHttpUrl('/api/push/unregister'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ tokenId: deviceTokenId }),
      }).catch(() => {});
    } catch {
      // ignore offline sign-out errors
    }

    try {
      await deleteDoc(doc(db, 'users', user.uid, 'pushTokens', deviceTokenId));
    } catch {
      // ignore if offline or already removed
    }
  }

  try {
    const messaging = await resolveMessagingInstance();
    if (messaging) {
      await deleteToken(messaging).catch(() => false);
    }
  } catch {
    // ignore
  }

  lastDiagnostics.fcmTokenActive = false;
  lastDiagnostics.webPushActive = false;
}

export function getCachedPushDiagnostics(): PushDiagnostics {
  return {
    ...lastDiagnostics,
    permission:
      typeof window !== 'undefined' && 'Notification' in window
        ? Notification.permission
        : 'unsupported',
    deviceTokenId: lastDiagnostics.deviceTokenId || getOrCreateDeviceTokenId(),
  };
}

export interface BackgroundPushDispatchRequest {
  kind: 'message' | 'group-message' | 'call';
  eventType:
    | 'msg:new'
    | 'call:ringing'
    | 'call:cancelled'
    | 'call:ended'
    | 'call:expired'
    | 'call:missed';
  eventId: string;
  recipientUids: string[];
  conversationId?: string;
  groupId?: string;
  groupName?: string;
  callId?: string;
  mode?: 'audio' | 'video';
  expiresAtMs?: number;
  senderDisplayName?: string;
}

export async function dispatchBackgroundPush(
  req: BackgroundPushDispatchRequest
): Promise<void> {
  const user = auth.currentUser;
  if (!user || req.recipientUids.length === 0) return;
  try {
    const idToken = await user.getIdToken();
    const res = await fetch(getRelayHttpUrl('/api/push/notify'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(req),
    });
    if (res.ok) {
      const data = (await res.json().catch(() => null)) as {
        invalidatedCurrentDevice?: boolean;
      } | null;
      if (data?.invalidatedCurrentDevice) {
        void syncPushSubscription({ user, forceRefresh: true });
      }
    }
  } catch {
    // Non-blocking: Firestore real-time persistence continues regardless of push relay reachability
  }
}

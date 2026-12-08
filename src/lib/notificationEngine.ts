import {
  getVibrationCapabilities,
  isAudioReady,
  playMessageNotificationChime,
  RingtonePreset,
  triggerVibration,
} from './ringtoneEngine';

export type AlertCycleFrequency = 'off' | 'hourly' | 'daily';
export type AlertCycleMode = 'both' | 'unread-only' | 'quiet-only';

export interface NotificationPrefs {
  messagePushEnabled: boolean;
  groupPushEnabled: boolean;
  callPushEnabled: boolean;
  soundEnabled: boolean;
  vibrationEnabled: boolean;
  ringtonePreset: RingtonePreset;
  ringtoneDefaultMigrated?: boolean;
  customRingtoneName?: string;
  cycleFrequency: AlertCycleFrequency;
  cycleMode: AlertCycleMode;
  missedCallDailyReminder: boolean;
}

export interface AirHubNotificationData {
  kind: 'message' | 'group-message' | 'call' | 'cycle' | 'missed-call';
  peerUid?: string;
  groupId?: string;
  callId?: string;
  missedCallIds?: string[];
  section?: 'chats' | 'updates' | 'communities' | 'calls';
  url?: string;
}

export interface AirHubNotificationPayload {
  title: string;
  body: string;
  tag: string;
  renotify?: boolean;
  requireInteraction?: boolean;
  silent?: boolean;
  vibrate?: number[];
  data: AirHubNotificationData;
  actions?: Array<{ action: string; title: string }>;
}

export interface CycleState {
  lastAlertAtMs: number;
  lastUnreadMsgAtMs: number;
}

export interface MissedCallRecord {
  callId: string;
  title: string;
  mode: 'audio' | 'video';
  isGroupCall: boolean;
  missedAtMs: number;
  seenAtMs: number | null;
  lastRemindedAtMs: number | null;
}

const PREFS_KEY_PREFIX = 'airhub_notif_prefs_';
const LAST_READ_KEY_PREFIX = 'airhub_last_read_';
const NOTIFIED_MSG_IDS_KEY_PREFIX = 'airhub_notified_msgs_';
const CYCLE_STATE_KEY_PREFIX = 'airhub_cycle_state_';
const MISSED_CALLS_KEY_PREFIX = 'airhub_missed_calls_';
const BANNER_DISMISS_KEY = 'airhub_push_banner_dismissed_at';

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  messagePushEnabled: true,
  groupPushEnabled: true,
  callPushEnabled: true,
  soundEnabled: true,
  vibrationEnabled: true,
  ringtonePreset: 'glass-chime',
  ringtoneDefaultMigrated: true,
  customRingtoneName: undefined,
  cycleFrequency: 'hourly',
  cycleMode: 'both',
  missedCallDailyReminder: true,
};

export function loadNotificationPrefs(uid: string): NotificationPrefs {
  try {
    const raw = localStorage.getItem(`${PREFS_KEY_PREFIX}${uid}`);
    if (!raw) return { ...DEFAULT_NOTIFICATION_PREFS };
    const parsed = JSON.parse(raw) as Partial<NotificationPrefs>;
    const merged: NotificationPrefs = {
      ...DEFAULT_NOTIFICATION_PREFS,
      ...parsed,
    };
    if (!parsed.ringtoneDefaultMigrated && (!parsed.ringtonePreset || parsed.ringtonePreset === 'classic-bell')) {
      merged.ringtonePreset = 'glass-chime';
      merged.ringtoneDefaultMigrated = true;
      localStorage.setItem(`${PREFS_KEY_PREFIX}${uid}`, JSON.stringify(merged));
    }
    return merged;
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFS };
  }
}

export function saveNotificationPrefs(uid: string, prefs: NotificationPrefs): void {
  try {
    localStorage.setItem(`${PREFS_KEY_PREFIX}${uid}`, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

export function getNotificationPermissionState(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestPushNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return Notification.permission;
  }
}

export function shouldShowPushPromptBanner(): boolean {
  const perm = getNotificationPermissionState();
  if (perm !== 'default') return false;
  try {
    const dismissedAt = Number(localStorage.getItem(BANNER_DISMISS_KEY) || '0');
    if (dismissedAt && Date.now() - dismissedAt < 86_400_000) return false;
  } catch {
    // ignore
  }
  return true;
}

export function dismissPushPromptBanner(): void {
  try {
    localStorage.setItem(BANNER_DISMISS_KEY, String(Date.now()));
  } catch {
    // ignore
  }
}

export function loadRoomLastReadMap(uid: string): Record<string, number> {
  try {
    const raw = localStorage.getItem(`${LAST_READ_KEY_PREFIX}${uid}`);
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function saveRoomLastReadMap(uid: string, map: Record<string, number>): void {
  try {
    localStorage.setItem(`${LAST_READ_KEY_PREFIX}${uid}`, JSON.stringify(map));
  } catch {
    // ignore
  }
}

const MAX_PERSISTED_MSG_IDS = 800;

export function loadNotifiedMessageIds(uid: string): Set<string> {
  try {
    const raw = localStorage.getItem(`${NOTIFIED_MSG_IDS_KEY_PREFIX}${uid}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id): id is string => typeof id === 'string' && id.length > 0));
  } catch {
    return new Set();
  }
}

export function saveNotifiedMessageIds(uid: string, ids: Iterable<string>): void {
  try {
    const arr = Array.from(ids);
    const trimmed = arr.length > MAX_PERSISTED_MSG_IDS ? arr.slice(-MAX_PERSISTED_MSG_IDS) : arr;
    localStorage.setItem(`${NOTIFIED_MSG_IDS_KEY_PREFIX}${uid}`, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

export async function updatePwaAppBadge(count: number): Promise<void> {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & {
    setAppBadge?: (contents?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  try {
    if (count > 0 && typeof nav.setAppBadge === 'function') {
      await nav.setAppBadge(count);
    } else if (count <= 0 && typeof nav.clearAppBadge === 'function') {
      await nav.clearAppBadge();
    }
  } catch {
    // Badge API unsupported in current context
  }
}

async function getReadySwRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const existing = await navigator.serviceWorker.getRegistration();
    if (existing) return existing;
    const ready = await Promise.race<ServiceWorkerRegistration | null>([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 700)),
    ]);
    return ready;
  } catch {
    return null;
  }
}

export async function clearNotificationsByTag(tag: string): Promise<void> {
  const reg = await getReadySwRegistration();
  if (!reg) return;
  try {
    const active = await reg.getNotifications({ tag });
    for (const n of active) n.close();
  } catch {
    // ignore
  }
}

const recentlyDeliveredTags = new Map<string, number>();

export async function deliverPushNotification(
  payload: AirHubNotificationPayload & { dedupeKey?: string },
  onClickInPage?: (data: AirHubNotificationData) => void
): Promise<boolean> {
  if (getNotificationPermissionState() !== 'granted') return false;

  if (payload.dedupeKey) {
    const now = Date.now();
    const prev = recentlyDeliveredTags.get(payload.dedupeKey);
    if (typeof prev === 'number' && now - prev < 60_000) {
      return false;
    }
    recentlyDeliveredTags.set(payload.dedupeKey, now);
    if (recentlyDeliveredTags.size > 150) {
      for (const [k, ts] of recentlyDeliveredTags.entries()) {
        if (now - ts > 60_000) recentlyDeliveredTags.delete(k);
      }
    }
  }

  const reg = await getReadySwRegistration();
  const options: NotificationOptions & {
    vibrate?: number[];
    renotify?: boolean;
    actions?: Array<{ action: string; title: string }>;
  } = {
    body: payload.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: payload.tag,
    renotify: payload.renotify ?? true,
    requireInteraction: payload.requireInteraction ?? false,
    silent: payload.silent ?? false,
    vibrate: payload.silent ? undefined : (payload.vibrate ?? [140, 60, 140]),
    data: payload.data,
    actions: payload.actions,
  };

  if (reg && typeof reg.showNotification === 'function') {
    try {
      await reg.showNotification(payload.title, options);
      return true;
    } catch {
      // Fall through to window Notification API if SW showNotification rejects
    }
  }

  try {
    const note = new Notification(payload.title, {
      body: payload.body,
      icon: '/pwa-192x192.png',
      tag: payload.tag,
      silent: payload.silent ?? false,
    });
    note.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore
      }
      note.close();
      onClickInPage?.(payload.data);
    };
    return true;
  } catch {
    return false;
  }
}

/* === SCREEN WAKE LOCK & BACKGROUND DEVICE WAKE ENGINE === */

interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: string, fn: () => void) => void;
}

const activeWakeTags = new Set<string>();
let activeWakeSentinel: WakeLockSentinelLike | null = null;
let wakeVisibilityBound = false;
let titleFlashTimer: number | null = null;
let originalDocTitle: string | null = null;

async function syncWakeLockState(): Promise<void> {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & {
    wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
  };
  if (!nav.wakeLock?.request) return;

  if (activeWakeTags.size === 0) {
    if (activeWakeSentinel) {
      const s = activeWakeSentinel;
      activeWakeSentinel = null;
      await s.release().catch(() => {});
    }
    return;
  }

  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
    return;
  }

  if (activeWakeSentinel && !activeWakeSentinel.released) return;

  try {
    const sentinel = await nav.wakeLock.request('screen');
    activeWakeSentinel = sentinel;
    sentinel.addEventListener?.('release', () => {
      if (activeWakeSentinel === sentinel) {
        activeWakeSentinel = null;
      }
    });
  } catch {
    // WakeLock denied or unsupported in current context
  }
}

export function clearAlertTitleFlash(): void {
  if (titleFlashTimer !== null && typeof window !== 'undefined') {
    window.clearInterval(titleFlashTimer);
    titleFlashTimer = null;
  }
  if (originalDocTitle && typeof document !== 'undefined') {
    document.title = originalDocTitle;
    originalDocTitle = null;
  }
}

export function installWakeVisibilityListeners(): void {
  if (wakeVisibilityBound || typeof document === 'undefined') return;
  wakeVisibilityBound = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      clearAlertTitleFlash();
      void syncWakeLockState();
    }
  });
  window.addEventListener('focus', () => {
    clearAlertTitleFlash();
    void syncWakeLockState();
  });
}

export function acquireWakeLock(tag: string): void {
  installWakeVisibilityListeners();
  activeWakeTags.add(tag);
  void syncWakeLockState();
}

export function releaseWakeLock(tag: string): void {
  activeWakeTags.delete(tag);
  void syncWakeLockState();
}

export function getNotificationEnvironmentStatus(): {
  permission: NotificationPermission | 'unsupported';
  audioReady: boolean;
  vibrationSupported: boolean;
  vibrationBlockedByVisibilityOrGesture: boolean;
} {
  const vib = getVibrationCapabilities();
  return {
    permission: getNotificationPermissionState(),
    audioReady: isAudioReady(),
    vibrationSupported: vib.supported,
    vibrationBlockedByVisibilityOrGesture: vib.supported && (!vib.visible || !vib.userActivated),
  };
}

export function wakeDeviceForAlert(params: {
  title: string;
  kind: 'call' | 'message';
  vibrationEnabled?: boolean;
  skipVibration?: boolean;
  durationMs?: number;
}): void {
  installWakeVisibilityListeners();
  const wakeTag = `alert:${params.kind}`;
  acquireWakeLock(wakeTag);
  const ttl = params.durationMs ?? (params.kind === 'call' ? 30_000 : 8_000);
  if (typeof window !== 'undefined') {
    window.setTimeout(() => releaseWakeLock(wakeTag), ttl);
  }

  if (params.vibrationEnabled !== false && !params.skipVibration) {
    triggerVibration(params.kind === 'call' ? [500, 250, 500, 250, 500] : [160, 70, 160]);
  }

  if (typeof document !== 'undefined' && (document.hidden || !document.hasFocus())) {
    if (!originalDocTitle) {
      originalDocTitle = document.title || 'AirHub';
    }
    if (titleFlashTimer !== null) {
      window.clearInterval(titleFlashTimer);
    }
    let flip = false;
    const badgeTitle = params.kind === 'call' ? `📞 ${params.title}` : `🔔 ${params.title}`;
    document.title = badgeTitle;
    titleFlashTimer = window.setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        clearAlertTitleFlash();
        return;
      }
      flip = !flip;
      document.title = flip ? originalDocTitle || 'AirHub' : badgeTitle;
    }, 1000);
  }

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel('airhub-wake');
      ch.postMessage({ type: 'AIRHUB_WAKE_ALERT', kind: params.kind, title: params.title, ts: Date.now() });
      ch.close();
    } catch {
      // ignore
    }
  }
}

/* === WHATSAPP-LIKE HOURLY / DAILY MESSAGE ALERT CYCLE === */

export function loadCycleState(uid: string): CycleState {
  const fallback: CycleState = {
    lastAlertAtMs: Date.now(),
    lastUnreadMsgAtMs: 0,
  };
  try {
    const raw = localStorage.getItem(`${CYCLE_STATE_KEY_PREFIX}${uid}`);
    if (!raw) {
      localStorage.setItem(`${CYCLE_STATE_KEY_PREFIX}${uid}`, JSON.stringify(fallback));
      return fallback;
    }
    return { ...fallback, ...(JSON.parse(raw) as Partial<CycleState>) };
  } catch {
    return fallback;
  }
}

export function saveCycleState(uid: string, state: CycleState): void {
  try {
    localStorage.setItem(`${CYCLE_STATE_KEY_PREFIX}${uid}`, JSON.stringify(state));
  } catch {
    // ignore
  }
}

export function recordUnreadMessageTimestamp(uid: string, tsMs: number): void {
  const current = loadCycleState(uid);
  if (tsMs > current.lastUnreadMsgAtMs) {
    saveCycleState(uid, { ...current, lastUnreadMsgAtMs: tsMs });
  }
}

export async function evaluateAlertCycle(params: {
  uid: string;
  prefs: NotificationPrefs;
  totalUnreadCount: number;
  unreadRoomCount: number;
  newestUnreadSender?: string;
  force?: boolean;
  onClickInPage?: (data: AirHubNotificationData) => void;
}): Promise<'unread' | 'quiet' | null> {
  const { uid, prefs, totalUnreadCount, unreadRoomCount, newestUnreadSender, force, onClickInPage } =
    params;
  if (prefs.cycleFrequency === 'off' && !force) return null;

  const intervalMs = prefs.cycleFrequency === 'daily' ? 86_400_000 : 3_600_000;
  const freqLabel = prefs.cycleFrequency === 'daily' ? 'Daily' : 'Hourly';
  const state = loadCycleState(uid);
  const now = Date.now();

  if (!force && now - state.lastAlertAtMs < intervalMs) {
    return null;
  }

  const receivedNewUnreadSinceLastCycle = state.lastUnreadMsgAtMs > state.lastAlertAtMs;
  const hasPendingUnread = totalUnreadCount > 0;

  let firedKind: 'unread' | 'quiet' | null = null;

  if (hasPendingUnread && prefs.cycleMode !== 'quiet-only') {
    const senderText = newestUnreadSender ? ` Latest from ${newestUnreadSender}.` : '';
    const title = `AirHub ${freqLabel} Unread Alert`;
    const body = `You have ${totalUnreadCount} unread message${
      totalUnreadCount === 1 ? '' : 's'
    } across ${Math.max(1, unreadRoomCount)} chat${
      unreadRoomCount === 1 ? '' : 's'
    }.${senderText}`;

    await deliverPushNotification(
      {
        title,
        body,
        tag: 'airhub-cycle-unread',
        renotify: true,
        vibrate: prefs.vibrationEnabled ? [180, 80, 180] : undefined,
        silent: !prefs.soundEnabled,
        data: {
          kind: 'cycle',
          section: 'chats',
          url: '/?section=chats',
        },
      },
      onClickInPage
    );
    playMessageNotificationChime(prefs.soundEnabled, prefs.vibrationEnabled);
    firedKind = 'unread';
  } else if (
    (!hasPendingUnread || !receivedNewUnreadSinceLastCycle) &&
    prefs.cycleMode !== 'unread-only'
  ) {
    const title = `AirHub ${freqLabel} Message Cycle`;
    const body =
      prefs.cycleFrequency === 'daily'
        ? 'Daily check-in: No new unread messages received in the past 24 hours.'
        : 'Hourly check-in: No new unread messages received in the past hour.';

    await deliverPushNotification(
      {
        title,
        body,
        tag: 'airhub-cycle-quiet',
        renotify: true,
        vibrate: prefs.vibrationEnabled ? [110, 60, 110] : undefined,
        silent: !prefs.soundEnabled,
        data: {
          kind: 'cycle',
          section: 'chats',
          url: '/?section=chats',
        },
      },
      onClickInPage
    );
    playMessageNotificationChime(prefs.soundEnabled, prefs.vibrationEnabled);
    firedKind = 'quiet';
  }

  saveCycleState(uid, {
    ...state,
    lastAlertAtMs: now,
  });

  return firedKind;
}

/* === DAILY MISSED CALL REMINDER (ONCE SEEN, NEVER REMINDED AGAIN) === */

export function loadMissedCallRegistry(uid: string): Record<string, MissedCallRecord> {
  try {
    const raw = localStorage.getItem(`${MISSED_CALLS_KEY_PREFIX}${uid}`);
    return raw ? (JSON.parse(raw) as Record<string, MissedCallRecord>) : {};
  } catch {
    return {};
  }
}

function saveMissedCallRegistry(
  uid: string,
  registry: Record<string, MissedCallRecord>
): void {
  try {
    localStorage.setItem(`${MISSED_CALLS_KEY_PREFIX}${uid}`, JSON.stringify(registry));
  } catch {
    // ignore
  }
}

export function syncMissedCallsRegistry(
  uid: string,
  missedCalls: Array<{
    callId: string;
    title: string;
    mode: 'audio' | 'video';
    isGroupCall: boolean;
    missedAtMs: number;
  }>,
  isViewingCallsScreen: boolean
): Record<string, MissedCallRecord> {
  const existing = loadMissedCallRegistry(uid);
  let changed = false;
  const now = Date.now();

  for (const item of missedCalls) {
    const prev = existing[item.callId];
    if (!prev) {
      existing[item.callId] = {
        callId: item.callId,
        title: item.title,
        mode: item.mode,
        isGroupCall: item.isGroupCall,
        missedAtMs: item.missedAtMs || now,
        seenAtMs: isViewingCallsScreen ? now : null,
        lastRemindedAtMs: null,
      };
      changed = true;
    } else {
      if (prev.title !== item.title) {
        prev.title = item.title;
        changed = true;
      }
      if (isViewingCallsScreen && prev.seenAtMs === null) {
        prev.seenAtMs = now;
        changed = true;
      }
    }
  }

  if (changed) {
    saveMissedCallRegistry(uid, existing);
  }
  return existing;
}

export function markMissedCallsSeen(
  uid: string,
  callIds?: string[]
): Record<string, MissedCallRecord> {
  const existing = loadMissedCallRegistry(uid);
  const now = Date.now();
  let changed = false;

  const targetIds = callIds && callIds.length > 0 ? new Set(callIds) : null;
  for (const rec of Object.values(existing)) {
    if ((!targetIds || targetIds.has(rec.callId)) && rec.seenAtMs === null) {
      rec.seenAtMs = now;
      changed = true;
    }
  }

  if (changed) {
    saveMissedCallRegistry(uid, existing);
  }
  void clearNotificationsByTag('airhub-missed-call-daily');
  return existing;
}

export function getUnseenMissedCalls(uid: string): MissedCallRecord[] {
  const registry = loadMissedCallRegistry(uid);
  return Object.values(registry)
    .filter((rec) => rec.seenAtMs === null)
    .sort((a, b) => b.missedAtMs - a.missedAtMs);
}

export async function evaluateDailyMissedCallReminders(params: {
  uid: string;
  prefs: NotificationPrefs;
  force?: boolean;
  onClickInPage?: (data: AirHubNotificationData) => void;
}): Promise<MissedCallRecord[]> {
  const { uid, prefs, force, onClickInPage } = params;
  if (!prefs.missedCallDailyReminder && !force) return [];

  const registry = loadMissedCallRegistry(uid);
  const now = Date.now();
  const ONE_DAY_MS = 86_400_000;

  const unseen = Object.values(registry)
    .filter((rec) => rec.seenAtMs === null)
    .sort((a, b) => b.missedAtMs - a.missedAtMs);

  if (unseen.length === 0) return [];

  const due = unseen.filter((rec) => {
    if (force) return true;
    if (rec.lastRemindedAtMs === null) {
      // Wait 2.5s after call ended before initial missed-call alert so simultaneous call UI finishes
      return now - rec.missedAtMs >= 2500;
    }
    return now - rec.lastRemindedAtMs >= ONE_DAY_MS;
  });

  if (due.length === 0) return [];

  for (const rec of unseen) {
    registry[rec.callId] = {
      ...rec,
      lastRemindedAtMs: now,
    };
  }
  saveMissedCallRegistry(uid, registry);

  const primary = unseen[0];
  const title =
    unseen.length === 1
      ? `Missed ${primary.mode === 'video' ? 'video' : 'voice'} call from ${primary.title}`
      : `${unseen.length} missed calls`;
  const names = Array.from(new Set(unseen.map((u) => u.title))).slice(0, 3).join(', ');
  const body =
    unseen.length === 1
      ? 'Daily reminder · Open Calls once to view and clear this reminder.'
      : `Daily reminder from ${names} · Open Calls once to view and clear.`;

  await deliverPushNotification(
    {
      title,
      body,
      tag: 'airhub-missed-call-daily',
      renotify: true,
      requireInteraction: true,
      vibrate: prefs.vibrationEnabled ? [220, 100, 220] : undefined,
      silent: !prefs.soundEnabled,
      data: {
        kind: 'missed-call',
        section: 'calls',
        missedCallIds: unseen.map((u) => u.callId),
        url: '/?section=calls',
      },
      actions: [
        { action: 'open-calls', title: 'View Calls' },
        { action: 'mark-seen', title: 'Mark Seen' },
      ],
    },
    onClickInPage
  );
  playMessageNotificationChime(prefs.soundEnabled, prefs.vibrationEnabled);

  return unseen;
}

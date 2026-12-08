import { registerSW } from 'virtual:pwa-register';
import { realtimeClient } from './realtimeClient';

declare const __APP_BUILD_ID__: string;
declare const __IS_DEV_SERVER__: boolean;

const CURRENT_BUILD_ID = typeof __APP_BUILD_ID__ !== 'undefined' ? __APP_BUILD_ID__ : 'dev';
const IS_DEV =
  typeof __IS_DEV_SERVER__ !== 'undefined' ? __IS_DEV_SERVER__ : import.meta.env.DEV;
const RELOAD_TS_KEY = 'airhub_pwa_last_reload_ts';
const RELOAD_TARGET_KEY = 'airhub_pwa_last_reload_target';

let swRegistration: ServiceWorkerRegistration | null = null;
let callBusy = false;
let pendingReloadTarget: string | null = null;
let reloading = false;
let initialized = false;
let hadControllerOnLoad = false;
let lastCheckedAt = 0;

function canReloadNow(targetKey: string): boolean {
  try {
    const lastTs = Number(sessionStorage.getItem(RELOAD_TS_KEY) || '0');
    const lastTarget = sessionStorage.getItem(RELOAD_TARGET_KEY) || '';
    const now = Date.now();
    if (now - lastTs < 15_000) return false;
    if (targetKey && lastTarget === targetKey && now - lastTs < 120_000) return false;
    return true;
  } catch {
    return true;
  }
}

function recordReloadAttempt(targetKey: string): void {
  try {
    sessionStorage.setItem(RELOAD_TS_KEY, String(Date.now()));
    if (targetKey) {
      sessionStorage.setItem(RELOAD_TARGET_KEY, targetKey);
    }
  } catch {
    // ignore storage limits
  }
}

function performSafeReload(targetKey = 'sw'): void {
  if (IS_DEV || reloading) return;
  if (!canReloadNow(targetKey)) return;
  if (callBusy) {
    pendingReloadTarget = targetKey;
    return;
  }
  reloading = true;
  recordReloadAttempt(targetKey);
  window.location.reload();
}

export function setPwaCallBusy(busy: boolean): void {
  callBusy = busy;
  if (!busy && pendingReloadTarget) {
    const target = pendingReloadTarget;
    pendingReloadTarget = null;
    performSafeReload(target);
  }
}

export function getAppBuildId(): string {
  return CURRENT_BUILD_ID;
}

async function clearStaleCachesAndReload(targetBuildId: string): Promise<void> {
  if (IS_DEV || !canReloadNow(targetBuildId)) return;
  try {
    if ('caches' in window) {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((n) => !n.includes('fonts'))
          .map((n) => caches.delete(n))
      );
    }
  } catch {
    // ignore cache cleanup error
  }
  performSafeReload(targetBuildId);
}

function promoteWaitingWorker(reg: ServiceWorkerRegistration | null): boolean {
  const waiting = reg?.waiting;
  if (waiting) {
    waiting.postMessage({ type: 'SKIP_WAITING' });
    return true;
  }
  return false;
}

function isProductionBuildMismatch(serverBuildId?: string | null): serverBuildId is string {
  return Boolean(
    !IS_DEV &&
      serverBuildId &&
      serverBuildId.startsWith('build_') &&
      CURRENT_BUILD_ID.startsWith('build_') &&
      serverBuildId !== CURRENT_BUILD_ID
  );
}

export async function checkForAppUpdateNow(force = false): Promise<'updated' | 'up-to-date'> {
  if (typeof window === 'undefined' || !navigator.onLine || IS_DEV) {
    return 'up-to-date';
  }

  const now = Date.now();
  if (!force && now - lastCheckedAt < 5000) {
    return 'up-to-date';
  }
  lastCheckedAt = now;

  try {
    const reg = swRegistration;
    if (reg) {
      if (promoteWaitingWorker(reg)) {
        return 'updated';
      }
      await reg.update();
      if (promoteWaitingWorker(reg)) {
        return 'updated';
      }
    }
  } catch {
    // Ignore transient SW check failure and continue with version check
  }

  try {
    for (const endpoint of [`/version.json?_t=${now}`, `/api/version?_t=${now}`]) {
      try {
        const res = await fetch(endpoint, { cache: 'no-store' });
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.includes('application/json')) {
          const data = (await res.json()) as { buildId?: string };
          if (isProductionBuildMismatch(data.buildId)) {
            await clearStaleCachesAndReload(data.buildId);
            return 'updated';
          }
          break;
        }
      } catch {
        // Try fallback version endpoint
      }
    }
  } catch {
    // Offline or server restarting
  }

  return 'up-to-date';
}

export function initInstantPwaUpdater(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  if (!('serviceWorker' in navigator)) return;

  if (IS_DEV) {
    // In Vite dev mode, register unified push/notification SW cleanly without triggering auto-reload loops
    void navigator.serviceWorker
      .register('/sw-notifications.js', { scope: '/' })
      .then((reg) => {
        swRegistration = reg;
      })
      .catch(() => {});
    return;
  }

  hadControllerOnLoad = Boolean(navigator.serviceWorker.controller);

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadControllerOnLoad) {
      hadControllerOnLoad = true;
      return;
    }
    performSafeReload('sw-controller');
  });

  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      swRegistration = registration;

      const promoteWaiting = () => {
        if (registration.waiting) {
          registration.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
      };

      promoteWaiting();
      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            promoteWaiting();
          }
        });
      });

      // Check shortly after startup + every 30s while visible
      window.setTimeout(() => void checkForAppUpdateNow(true), 500);
      window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          void checkForAppUpdateNow(false);
        }
      }, 30_000);
    },
    onNeedRefresh() {
      promoteWaitingWorker(swRegistration);
    },
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void checkForAppUpdateNow(true);
    }
  });

  window.addEventListener('focus', () => {
    void checkForAppUpdateNow(false);
  });

  window.addEventListener('online', () => {
    void checkForAppUpdateNow(true);
  });

  realtimeClient.subscribe((event, payload) => {
    if (event === 'ws:connected') {
      void checkForAppUpdateNow(false);
    } else if (event === 'server:version') {
      const data = payload as { buildId?: string } | null;
      if (isProductionBuildMismatch(data?.buildId)) {
        void checkForAppUpdateNow(true);
      }
    }
  });
}

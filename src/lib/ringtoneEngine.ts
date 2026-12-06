export type RingtonePreset =
  | 'device-custom'
  | 'classic-bell'
  | 'marimba-pulse'
  | 'crystal-chime';

export const RINGTONE_PRESETS: Array<{
  id: RingtonePreset;
  label: string;
  description: string;
}> = [
  {
    id: 'device-custom',
    label: "Device's Own Ringtone",
    description: 'Use an audio/ringtone file picked from your phone or computer',
  },
  {
    id: 'classic-bell',
    label: 'Classic Device Bell',
    description: 'Crisp dual-harmonic phone ring cadence',
  },
  {
    id: 'marimba-pulse',
    label: 'Marimba Pulse',
    description: 'Warm percussive WhatsApp-inspired melodic loop',
  },
  {
    id: 'crystal-chime',
    label: 'AirHub Spatial Chime',
    description: 'Soft polyphonic harmonic chime',
  },
];

interface StoredRingtoneRecord {
  uid: string;
  name: string;
  mimeType: string;
  size: number;
  blob: Blob;
  savedAtMs: number;
}

const DB_NAME = 'airhub_ringtone_db';
const STORE_NAME = 'ringtones';

let sharedAudioCtx: AudioContext | null = null;
let audioUnlocked = false;
let unlockListenersAttached = false;
let activeRingCleanup: (() => void) | null = null;
let activePreviewCleanup: (() => void) | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function installAudioUnlockListeners(): void {
  if (unlockListenersAttached || typeof window === 'undefined') return;
  unlockListenersAttached = true;

  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().then(() => {
        audioUnlocked = true;
      }).catch(() => {});
    } else if (ctx) {
      audioUnlocked = true;
    }
  };

  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
  window.addEventListener('touchstart', unlock, { passive: true });
}

export function isAudioReady(): boolean {
  return audioUnlocked || sharedAudioCtx?.state === 'running';
}

function openRingtoneDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'uid' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

export async function saveCustomRingtoneFile(
  uid: string,
  file: File
): Promise<{ name: string; size: number; mimeType: string }> {
  const db = await openRingtoneDb();
  const record: StoredRingtoneRecord = {
    uid,
    name: file.name || 'Device Ringtone',
    mimeType: file.type || 'audio/mpeg',
    size: file.size,
    blob: file,
    savedAtMs: Date.now(),
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to store ringtone'));
  });
  db.close();
  return { name: record.name, size: record.size, mimeType: record.mimeType };
}

export async function loadCustomRingtone(
  uid: string
): Promise<StoredRingtoneRecord | null> {
  try {
    const db = await openRingtoneDb();
    const record = await new Promise<StoredRingtoneRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(uid);
      req.onsuccess = () => resolve((req.result as StoredRingtoneRecord) || null);
      req.onerror = () => reject(req.error || new Error('Failed to load ringtone'));
    });
    db.close();
    return record;
  } catch {
    return null;
  }
}

export async function clearCustomRingtone(uid: string): Promise<void> {
  try {
    const db = await openRingtoneDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(uid);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to delete ringtone'));
    });
    db.close();
  } catch {
    // ignore
  }
}

export function triggerVibration(pattern: number | number[]): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // ignore browser restrictions
  }
}

export function stopVibration(): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(0);
  } catch {
    // ignore
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  type: OscillatorType,
  peakGain: number
): void {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.03);
}

function playSynthRingCycle(preset: Exclude<RingtonePreset, 'device-custom'>): void {
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== 'running') return;

  if (preset === 'classic-bell') {
    // Classic dual-tone telephone ring burst
    [0, 0.34].forEach((offset) => {
      playTone(ctx, 440, offset, 0.28, 'sine', 0.14);
      playTone(ctx, 480, offset, 0.28, 'sine', 0.12);
    });
  } else if (preset === 'marimba-pulse') {
    const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 659.25];
    notes.forEach((n, idx) => {
      playTone(ctx, n, idx * 0.14, 0.22, 'triangle', 0.16);
    });
  } else {
    // Crystal AirHub spatial chime
    const notes = [587.33, 880, 1174.66];
    notes.forEach((n, idx) => {
      playTone(ctx, n, idx * 0.18, 0.48, 'sine', 0.13);
    });
    playTone(ctx, 1318.51, 0.72, 0.52, 'sine', 0.1);
  }
}

export function playMessageNotificationChime(
  soundEnabled: boolean,
  vibrationEnabled: boolean
): void {
  if (vibrationEnabled) {
    triggerVibration([95, 55, 95]);
  }
  if (!soundEnabled) return;
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== 'running') return;
  playTone(ctx, 740, 0, 0.12, 'sine', 0.11);
  playTone(ctx, 987.77, 0.09, 0.18, 'sine', 0.11);
}

export function stopIncomingCallRing(): void {
  if (activeRingCleanup) {
    activeRingCleanup();
    activeRingCleanup = null;
  }
  stopVibration();
}

export function stopRingtonePreview(): void {
  if (activePreviewCleanup) {
    activePreviewCleanup();
    activePreviewCleanup = null;
  }
  stopVibration();
}

export interface StartRingOptions {
  uid: string;
  preset: RingtonePreset;
  soundEnabled: boolean;
  vibrationEnabled: boolean;
  onAutoplayBlocked?: (blocked: boolean) => void;
}

export async function startIncomingCallRing(
  options: StartRingOptions
): Promise<() => void> {
  stopIncomingCallRing();

  let cancelled = false;
  let audioEl: HTMLAudioElement | null = null;
  let objectUrl: string | null = null;
  let synthTimer: number | null = null;
  let vibrateTimer: number | null = null;

  const cleanup = () => {
    cancelled = true;
    if (synthTimer !== null) window.clearInterval(synthTimer);
    if (vibrateTimer !== null) window.clearInterval(vibrateTimer);
    if (audioEl) {
      audioEl.pause();
      audioEl.src = '';
      audioEl = null;
    }
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
    stopVibration();
    options.onAutoplayBlocked?.(false);
  };

  activeRingCleanup = cleanup;

  if (options.vibrationEnabled) {
    triggerVibration([500, 300, 500, 800]);
    vibrateTimer = window.setInterval(() => {
      if (!cancelled) {
        triggerVibration([500, 300, 500, 800]);
      }
    }, 2350);
  }

  if (options.soundEnabled) {
    let customStarted = false;

    if (options.preset === 'device-custom') {
      const stored = await loadCustomRingtone(options.uid);
      if (cancelled) return cleanup;
      if (stored?.blob) {
        objectUrl = URL.createObjectURL(stored.blob);
        audioEl = new Audio(objectUrl);
        audioEl.loop = true;
        audioEl.volume = 0.92;
        try {
          await audioEl.play();
          customStarted = true;
          options.onAutoplayBlocked?.(false);
        } catch {
          options.onAutoplayBlocked?.(true);
        }
      }
    }

    if (!customStarted && !cancelled) {
      const fallbackPreset: Exclude<RingtonePreset, 'device-custom'> =
        options.preset === 'device-custom' ? 'classic-bell' : options.preset;

      const ctx = getAudioContext();
      if (ctx && ctx.state === 'suspended') {
        try {
          await ctx.resume();
        } catch {
          // still suspended until gesture
        }
      }

      if (ctx && ctx.state === 'running') {
        options.onAutoplayBlocked?.(false);
        playSynthRingCycle(fallbackPreset);
      } else {
        options.onAutoplayBlocked?.(true);
      }

      synthTimer = window.setInterval(() => {
        if (cancelled) return;
        const c = getAudioContext();
        if (c && c.state === 'running') {
          options.onAutoplayBlocked?.(false);
          playSynthRingCycle(fallbackPreset);
        }
      }, 2400);
    }
  }

  return cleanup;
}

export async function playRingtonePreview(
  uid: string,
  preset: RingtonePreset,
  vibrationEnabled: boolean
): Promise<void> {
  stopRingtonePreview();
  const stop = await startIncomingCallRing({
    uid,
    preset,
    soundEnabled: true,
    vibrationEnabled,
  });
  let stopped = false;
  const finish = () => {
    if (stopped) return;
    stopped = true;
    stop();
  };
  activePreviewCleanup = finish;
  window.setTimeout(finish, 3600);
}

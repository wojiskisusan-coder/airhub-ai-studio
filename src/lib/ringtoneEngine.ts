export type RingtonePreset =
  | 'glass-chime'
  | 'device-custom'
  | 'classic-bell'
  | 'marimba-pulse'
  | 'crystal-chime';

export const AIRHUB_CHIME_NOTIFICATION_URL =
  '/assets/aistudio/AirHub_Chime__trim_0_00-0_01__Audio_32e849c0.mp3';

export const GLASS_CHIME_CALL_RINGTONE_URL =
  '/assets/aistudio/Glass_Chime_Notification_Audio_53803a48.mp3';

export const RINGTONE_PRESETS: Array<{
  id: RingtonePreset;
  label: string;
  description: string;
}> = [
  {
    id: 'glass-chime',
    label: 'Glass Chime Notification',
    description: 'AirHub signature Phone & Video call ringtone',
  },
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

export interface SoundEventEntry {
  kind:
    | 'message-alert'
    | 'message-in-chat'
    | 'message-sent'
    | 'incoming-call-ring'
    | 'incoming-video-ring'
    | 'outgoing-ringback'
    | 'call-connected'
    | 'call-ended';
  playedAt: number;
  method: 'mp3-webaudio' | 'mp3-html-audio' | 'webaudio' | 'html-audio' | 'blocked';
  assetUrl?: string;
}

const DB_NAME = 'airhub_ringtone_db';
const STORE_NAME = 'ringtones';

let sharedAudioCtx: AudioContext | null = null;
let audioUnlocked = false;
let unlockListenersAttached = false;
let activeRingCleanup: (() => void) | null = null;
let activeRingbackCleanup: (() => void) | null = null;
let activePreviewCleanup: (() => void) | null = null;
let activeRingSessionSeq = 0;
const lastChimePlayedAt = new Map<string, number>();
const wavUrlCache = new Map<string, string>();
const decodedBufferCache = new Map<string, AudioBuffer>();
const decodingPromises = new Map<string, Promise<AudioBuffer | null>>();

export interface VibrationCapabilities {
  supported: boolean;
  visible: boolean;
  userActivated: boolean;
}

export function getVibrationCapabilities(): VibrationCapabilities {
  if (typeof navigator === 'undefined') {
    return { supported: false, visible: false, userActivated: false };
  }
  const supported = typeof navigator.vibrate === 'function';
  const visible = typeof document === 'undefined' ? true : document.visibilityState === 'visible';
  const navWithActivation = navigator as Navigator & {
    userActivation?: { hasBeenActive?: boolean; isActive?: boolean };
  };
  const userActivated =
    navWithActivation.userActivation !== undefined
      ? Boolean(navWithActivation.userActivation.hasBeenActive || navWithActivation.userActivation.isActive)
      : audioUnlocked;
  return { supported, visible, userActivated };
}

function recordSoundEvent(entry: SoundEventEntry): void {
  if (typeof window === 'undefined') return;
  const win = window as unknown as { __airhubSoundLog?: SoundEventEntry[] };
  if (!Array.isArray(win.__airhubSoundLog)) {
    win.__airhubSoundLog = [];
  }
  win.__airhubSoundLog.push(entry);
  if (win.__airhubSoundLog.length > 60) {
    win.__airhubSoundLog.shift();
  }
}

interface SynthNoteSpec {
  freqs: number[];
  startSec: number;
  durationSec: number;
  gain: number;
  wave?: 'sine' | 'triangle';
}

function buildWavBlobUrl(
  cacheKey: string,
  totalDurationSec: number,
  notes: SynthNoteSpec[]
): string | null {
  if (typeof window === 'undefined' || typeof Blob === 'undefined') return null;
  const cached = wavUrlCache.get(cacheKey);
  if (cached) return cached;

  const sampleRate = 22050;
  const numSamples = Math.max(1, Math.floor(totalDurationSec * sampleRate));
  const samples = new Float32Array(numSamples);

  for (const note of notes) {
    const startIdx = Math.max(0, Math.floor(note.startSec * sampleRate));
    const lenSamples = Math.max(1, Math.floor(note.durationSec * sampleRate));
    const endIdx = Math.min(numSamples, startIdx + lenSamples);
    const attackSamples = Math.max(1, Math.floor(0.015 * sampleRate));
    const wave = note.wave || 'sine';

    for (let i = startIdx; i < endIdx; i++) {
      const localIdx = i - startIdx;
      const t = localIdx / sampleRate;
      const progress = localIdx / lenSamples;
      const attack = localIdx < attackSamples ? localIdx / attackSamples : 1;
      const decay = Math.pow(Math.max(0, 1 - progress), 1.45);
      const env = attack * decay * note.gain;

      let sum = 0;
      for (const f of note.freqs) {
        const phase = 2 * Math.PI * f * t;
        if (wave === 'triangle') {
          sum += (2 / Math.PI) * Math.asin(Math.sin(phase));
        } else {
          sum += Math.sin(phase);
        }
      }
      samples[i] += (sum / Math.max(1, note.freqs.length)) * env;
    }
  }

  const dataByteLength = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-0.98, Math.min(0.98, samples[i]));
    view.setInt16(offset, Math.round(clamped * 32767), true);
    offset += 2;
  }

  const url = URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
  wavUrlCache.set(cacheKey, url);
  return url;
}

function getRingNotesForPreset(
  preset: Exclude<RingtonePreset, 'device-custom'>,
  callMode: 'audio' | 'video' = 'audio'
): { totalSec: number; notes: SynthNoteSpec[] } {
  if (preset === 'classic-bell') {
    if (callMode === 'video') {
      return {
        totalSec: 2.2,
        notes: [
          { freqs: [523.25, 659.25], startSec: 0, durationSec: 0.28, gain: 0.48 },
          { freqs: [587.33, 783.99], startSec: 0.32, durationSec: 0.32, gain: 0.5 },
          { freqs: [659.25, 987.77], startSec: 0.68, durationSec: 0.42, gain: 0.48 },
        ],
      };
    }
    return {
      totalSec: 2.2,
      notes: [
        { freqs: [440, 480], startSec: 0, durationSec: 0.34, gain: 0.48 },
        { freqs: [440, 480], startSec: 0.42, durationSec: 0.34, gain: 0.48 },
      ],
    };
  }

  if (preset === 'marimba-pulse') {
    const base =
      callMode === 'video'
        ? [587.33, 739.99, 880, 1174.66, 880, 739.99]
        : [523.25, 659.25, 783.99, 1046.5, 783.99, 659.25];
    return {
      totalSec: 2.2,
      notes: base.map((f, idx) => ({
        freqs: [f],
        startSec: idx * 0.14,
        durationSec: 0.24,
        gain: 0.46,
        wave: 'triangle' as const,
      })),
    };
  }

  // glass-chime / crystal-chime fallback synth
  const notes: SynthNoteSpec[] = (
    callMode === 'video' ? [659.25, 987.77, 1318.51] : [587.33, 880, 1174.66]
  ).map((f, idx) => ({
    freqs: [f],
    startSec: idx * 0.18,
    durationSec: 0.5,
    gain: 0.42,
  }));
  notes.push({
    freqs: [callMode === 'video' ? 1567.98 : 1318.51],
    startSec: 0.72,
    durationSec: 0.56,
    gain: 0.34,
  });
  return { totalSec: 2.3, notes };
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx({ latencyHint: 'interactive' });
    sharedAudioCtx.addEventListener?.('statechange', () => {
      if (sharedAudioCtx?.state === 'running') {
        audioUnlocked = true;
      }
    });
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

async function loadDecodedAudioBuffer(url: string): Promise<AudioBuffer | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return null;
  const cached = decodedBufferCache.get(url);
  if (cached) return cached;

  const pending = decodingPromises.get(url);
  if (pending) return pending;

  const task = (async () => {
    try {
      const ctx = getAudioContext();
      if (!ctx) return null;
      const res = await fetch(url, { cache: 'force-cache' });
      if (!res.ok) return null;
      const buf = await res.arrayBuffer();
      const decoded = await ctx.decodeAudioData(buf.slice(0));
      decodedBufferCache.set(url, decoded);
      return decoded;
    } catch {
      return null;
    } finally {
      decodingPromises.delete(url);
    }
  })();

  decodingPromises.set(url, task);
  return task;
}

export function unlockAudioEngine(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const warmAssets = () => {
    void loadDecodedAudioBuffer(AIRHUB_CHIME_NOTIFICATION_URL);
    void loadDecodedAudioBuffer(GLASS_CHIME_CALL_RINGTONE_URL);
  };
  if (ctx.state === 'running') {
    audioUnlocked = true;
    warmAssets();
    return;
  }
  void ctx
    .resume()
    .then(() => {
      audioUnlocked = true;
      warmAssets();
    })
    .catch(() => {});
}

export function installAudioUnlockListeners(): void {
  if (unlockListenersAttached || typeof window === 'undefined') return;
  unlockListenersAttached = true;

  const unlock = () => {
    unlockAudioEngine();
  };

  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
  window.addEventListener('touchstart', unlock, { passive: true });
  window.addEventListener('click', unlock, { passive: true });
  window.addEventListener('pagehide', () => {
    stopIncomingCallRing();
    stopOutgoingRingback();
  });

  if (typeof navigator !== 'undefined' && navigator.mediaDevices?.addEventListener) {
    navigator.mediaDevices.addEventListener('devicechange', () => {
      if (sharedAudioCtx && sharedAudioCtx.state === 'suspended' && audioUnlocked) {
        void sharedAudioCtx.resume().catch(() => {});
      }
    });
  }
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

export function triggerVibration(pattern: number | number[]): boolean {
  const caps = getVibrationCapabilities();
  if (!caps.supported) return false;
  // Android Chrome blocks navigator.vibrate() on background/hidden tabs or without prior user activation;
  // background vibration must be supplied via ServiceWorker showNotification({ vibrate }).
  if (!caps.visible || !caps.userActivated) return false;
  try {
    return Boolean(navigator.vibrate(pattern));
  } catch {
    return false;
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
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.018);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.03);
}

function playSynthNotes(ctx: AudioContext, notes: SynthNoteSpec[]): void {
  for (const n of notes) {
    const gainEach = n.gain / Math.max(1, n.freqs.length);
    for (const f of n.freqs) {
      playTone(ctx, f, n.startSec, n.durationSec, n.wave || 'sine', gainEach * 0.45);
    }
  }
}

function releaseAudioElement(el: HTMLAudioElement): void {
  try {
    el.pause();
    el.removeAttribute('src');
    el.load();
  } catch {
    // ignore
  }
}

async function playMp3OneShotOrFallback(
  kind: SoundEventEntry['kind'],
  assetUrl: string,
  fallbackCacheKey: string,
  fallbackDurationSec: number,
  fallbackNotes: SynthNoteSpec[],
  volume = 0.85
): Promise<void> {
  const now = Date.now();
  const prev = lastChimePlayedAt.get(kind) || 0;
  if (now - prev < 350) return;
  lastChimePlayedAt.set(kind, now);

  // Prefer Web Audio API first so short notification chimes mix cleanly without seizing MediaSession/AudioFocus from YouTube or music players
  const ctx = getAudioContext();
  if (ctx) {
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // ignore
      }
    }
    if (ctx.state === 'running') {
      const buffer = await loadDecodedAudioBuffer(assetUrl);
      if (buffer) {
        const src = ctx.createBufferSource();
        const gain = ctx.createGain();
        src.buffer = buffer;
        gain.gain.value = volume;
        src.connect(gain);
        gain.connect(ctx.destination);
        src.onended = () => {
          try {
            src.disconnect();
            gain.disconnect();
          } catch {
            // ignore
          }
        };
        src.start();
        recordSoundEvent({
          kind,
          playedAt: Date.now(),
          method: 'mp3-webaudio',
          assetUrl,
        });
        return;
      }
    }
  }

  if (typeof Audio !== 'undefined') {
    try {
      const el = new Audio(assetUrl);
      el.volume = volume;
      el.onended = () => releaseAudioElement(el);
      el.onerror = () => releaseAudioElement(el);
      await el.play();
      recordSoundEvent({
        kind,
        playedAt: Date.now(),
        method: 'mp3-html-audio',
        assetUrl,
      });
      return;
    } catch {
      // Fall back to synthesized WAV/WebAudio below
    }
  }

  await playOneShotSound(kind, fallbackCacheKey, fallbackDurationSec, fallbackNotes, volume);
}

async function playOneShotSound(
  kind: SoundEventEntry['kind'],
  cacheKey: string,
  totalDurationSec: number,
  notes: SynthNoteSpec[],
  volume = 0.72
): Promise<void> {
  const ctx = getAudioContext();
  if (ctx) {
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // try HTMLAudio fallback below
      }
    }
    if (ctx.state === 'running') {
      playSynthNotes(ctx, notes);
      recordSoundEvent({ kind, playedAt: Date.now(), method: 'webaudio' });
      return;
    }
  }

  const wavUrl = buildWavBlobUrl(cacheKey, totalDurationSec, notes);
  if (wavUrl && typeof Audio !== 'undefined') {
    try {
      const el = new Audio(wavUrl);
      el.volume = volume;
      el.onended = () => releaseAudioElement(el);
      await el.play();
      recordSoundEvent({ kind, playedAt: Date.now(), method: 'html-audio' });
      return;
    } catch {
      // Blocked by browser autoplay before gesture
    }
  }

  recordSoundEvent({ kind, playedAt: Date.now(), method: 'blocked' });
}

export function playMessageNotificationChime(
  soundEnabled: boolean,
  vibrationEnabled: boolean,
  skipVibration = false
): void {
  if (vibrationEnabled && !skipVibration) {
    triggerVibration([160, 70, 160]);
  }
  if (!soundEnabled) return;

  void playMp3OneShotOrFallback(
    'message-alert',
    AIRHUB_CHIME_NOTIFICATION_URL,
    'msg-alert-v2',
    0.42,
    [
      { freqs: [783.99, 1174.66], startSec: 0, durationSec: 0.14, gain: 0.55 },
      { freqs: [1046.5, 1567.98], startSec: 0.11, durationSec: 0.25, gain: 0.6 },
    ],
    0.85
  );
}

export function playMessageInChatChime(soundEnabled: boolean): void {
  if (!soundEnabled) return;
  void playMp3OneShotOrFallback(
    'message-in-chat',
    AIRHUB_CHIME_NOTIFICATION_URL,
    'msg-inchat-v1',
    0.26,
    [
      { freqs: [659.25], startSec: 0, durationSec: 0.11, gain: 0.36 },
      { freqs: [880], startSec: 0.07, durationSec: 0.16, gain: 0.38 },
    ],
    0.6
  );
}

export function playMessageSentChime(soundEnabled: boolean): void {
  if (!soundEnabled) return;
  void playOneShotSound(
    'message-sent',
    'msg-sent-v1',
    0.18,
    [
      { freqs: [523.25], startSec: 0, durationSec: 0.07, gain: 0.28, wave: 'triangle' },
      { freqs: [783.99], startSec: 0.05, durationSec: 0.11, gain: 0.32, wave: 'triangle' },
    ],
    0.45
  );
}

export function playCallConnectedTone(soundEnabled: boolean): void {
  if (!soundEnabled) return;
  void playOneShotSound(
    'call-connected',
    'call-connected-v1',
    0.34,
    [
      { freqs: [523.25], startSec: 0, durationSec: 0.12, gain: 0.4 },
      { freqs: [783.99], startSec: 0.1, durationSec: 0.2, gain: 0.44 },
    ],
    0.6
  );
}

export function playCallEndedTone(soundEnabled: boolean): void {
  if (!soundEnabled) return;
  void playOneShotSound(
    'call-ended',
    'call-ended-v1',
    0.32,
    [
      { freqs: [523.25], startSec: 0, durationSec: 0.11, gain: 0.38 },
      { freqs: [349.23], startSec: 0.1, durationSec: 0.18, gain: 0.36 },
    ],
    0.55
  );
}

export function stopIncomingCallRing(): void {
  activeRingSessionSeq += 1;
  if (activeRingCleanup) {
    const fn = activeRingCleanup;
    activeRingCleanup = null;
    fn();
  }
  stopVibration();
}

export function stopOutgoingRingback(): void {
  if (activeRingbackCleanup) {
    activeRingbackCleanup();
    activeRingbackCleanup = null;
  }
}

export function stopRingtonePreview(): void {
  if (activePreviewCleanup) {
    activePreviewCleanup();
    activePreviewCleanup = null;
  }
  stopVibration();
}

export function startOutgoingRingback(soundEnabled: boolean): () => void {
  stopOutgoingRingback();
  if (!soundEnabled) {
    return () => {};
  }

  let cancelled = false;
  let timer: number | null = null;

  const firePulse = () => {
    if (cancelled) return;
    void playOneShotSound(
      'outgoing-ringback',
      'outgoing-ringback-v1',
      0.85,
      [{ freqs: [440, 480], startSec: 0, durationSec: 0.65, gain: 0.24 }],
      0.42
    );
  };

  firePulse();
  timer = window.setInterval(firePulse, 3000);

  const cleanup = () => {
    cancelled = true;
    if (timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
  };
  activeRingbackCleanup = cleanup;
  return cleanup;
}

export interface StartRingOptions {
  uid: string;
  preset: RingtonePreset;
  soundEnabled: boolean;
  vibrationEnabled: boolean;
  callMode?: 'audio' | 'video';
  onAutoplayBlocked?: (blocked: boolean) => void;
}

export async function startIncomingCallRing(
  options: StartRingOptions
): Promise<() => void> {
  stopIncomingCallRing();
  const sessionSeq = ++activeRingSessionSeq;

  const callMode = options.callMode || 'audio';
  const eventKind = callMode === 'video' ? 'incoming-video-ring' : 'incoming-call-ring';

  let cancelled = false;
  let audioEl: HTMLAudioElement | null = null;
  let bufferSource: AudioBufferSourceNode | null = null;
  let bufferGain: GainNode | null = null;
  let customObjectUrl: string | null = null;
  let synthTimer: number | null = null;
  let vibrateTimer: number | null = null;
  let gestureRetryHandler: (() => void) | null = null;

  const isStale = () => cancelled || sessionSeq !== activeRingSessionSeq;

  const cleanup = () => {
    cancelled = true;
    if (synthTimer !== null) {
      window.clearInterval(synthTimer);
      synthTimer = null;
    }
    if (vibrateTimer !== null) {
      window.clearInterval(vibrateTimer);
      vibrateTimer = null;
    }
    if (gestureRetryHandler && typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', gestureRetryHandler);
      window.removeEventListener('keydown', gestureRetryHandler);
      gestureRetryHandler = null;
    }
    if (bufferSource) {
      try {
        bufferSource.stop();
        bufferSource.disconnect();
      } catch {
        // ignore
      }
      bufferSource = null;
    }
    if (bufferGain) {
      try {
        bufferGain.disconnect();
      } catch {
        // ignore
      }
      bufferGain = null;
    }
    if (audioEl) {
      releaseAudioElement(audioEl);
      audioEl = null;
    }
    if (customObjectUrl) {
      URL.revokeObjectURL(customObjectUrl);
      customObjectUrl = null;
    }
    stopVibration();
    options.onAutoplayBlocked?.(false);
  };

  activeRingCleanup = cleanup;

  if (options.vibrationEnabled) {
    triggerVibration([500, 300, 500, 800]);
    vibrateTimer = window.setInterval(() => {
      if (!isStale()) {
        triggerVibration([500, 300, 500, 800]);
      }
    }, 2350);
  }

  if (options.soundEnabled) {
    let audioStarted = false;

    if (options.preset === 'device-custom') {
      const stored = await loadCustomRingtone(options.uid);
      if (isStale()) {
        cleanup();
        return cleanup;
      }
      if (stored?.blob) {
        customObjectUrl = URL.createObjectURL(stored.blob);
        audioEl = new Audio(customObjectUrl);
        audioEl.loop = true;
        audioEl.volume = 0.92;
        try {
          await audioEl.play();
          if (isStale()) {
            cleanup();
            return cleanup;
          }
          audioStarted = true;
          options.onAutoplayBlocked?.(false);
          recordSoundEvent({ kind: eventKind, playedAt: Date.now(), method: 'html-audio' });
        } catch {
          if (!isStale()) options.onAutoplayBlocked?.(true);
        }
      }
    } else if (options.preset === 'glass-chime') {
      // Prefer Web Audio API first so incoming ringtones do NOT hijack OS MediaSession controls or behave like a music player
      const ctx = getAudioContext();
      if (ctx) {
        if (ctx.state === 'suspended') {
          try {
            await ctx.resume();
          } catch {
            // ignore
          }
        }
        if (isStale()) {
          cleanup();
          return cleanup;
        }
        if (ctx.state === 'running') {
          const buf = await loadDecodedAudioBuffer(GLASS_CHIME_CALL_RINGTONE_URL);
          if (isStale()) {
            cleanup();
            return cleanup;
          }
          if (buf) {
            const src = ctx.createBufferSource();
            const gain = ctx.createGain();
            src.buffer = buf;
            src.loop = true;
            gain.gain.value = 0.9;
            src.connect(gain);
            gain.connect(ctx.destination);
            src.start();
            bufferSource = src;
            bufferGain = gain;
            audioStarted = true;
            options.onAutoplayBlocked?.(false);
            recordSoundEvent({
              kind: eventKind,
              playedAt: Date.now(),
              method: 'mp3-webaudio',
              assetUrl: GLASS_CHIME_CALL_RINGTONE_URL,
            });
          }
        }
      }

      if (!audioStarted && !isStale() && typeof Audio !== 'undefined') {
        audioEl = new Audio(GLASS_CHIME_CALL_RINGTONE_URL);
        audioEl.loop = true;
        audioEl.volume = 0.92;
        try {
          await audioEl.play();
          if (isStale()) {
            cleanup();
            return cleanup;
          }
          audioStarted = true;
          options.onAutoplayBlocked?.(false);
          recordSoundEvent({
            kind: eventKind,
            playedAt: Date.now(),
            method: 'mp3-html-audio',
            assetUrl: GLASS_CHIME_CALL_RINGTONE_URL,
          });
        } catch {
          // Reported as blocked below with gesture retry handler
        }
      }
    }

    if (!audioStarted && !isStale() && options.preset !== 'glass-chime') {
      const fallbackPreset: Exclude<RingtonePreset, 'device-custom'> =
        options.preset === 'device-custom' ? 'glass-chime' : options.preset;
      const spec = getRingNotesForPreset(fallbackPreset, callMode);

      const ctx = getAudioContext();
      if (ctx && ctx.state === 'suspended') {
        try {
          await ctx.resume();
        } catch {
          // handled below
        }
      }
      if (isStale()) {
        cleanup();
        return cleanup;
      }

      if (ctx && ctx.state === 'running') {
        options.onAutoplayBlocked?.(false);
        playSynthNotes(ctx, spec.notes);
        recordSoundEvent({ kind: eventKind, playedAt: Date.now(), method: 'webaudio' });
        audioStarted = true;

        synthTimer = window.setInterval(() => {
          if (isStale()) return;
          const c = getAudioContext();
          if (c && c.state === 'running') {
            playSynthNotes(c, spec.notes);
          }
        }, 2400);
      } else {
        const wavUrl = buildWavBlobUrl(
          `ring-${fallbackPreset}-${callMode}`,
          spec.totalSec,
          spec.notes
        );
        if (wavUrl && typeof Audio !== 'undefined') {
          audioEl = new Audio(wavUrl);
          audioEl.loop = true;
          audioEl.volume = 0.85;
          try {
            await audioEl.play();
            if (isStale()) {
              cleanup();
              return cleanup;
            }
            audioStarted = true;
            options.onAutoplayBlocked?.(false);
            recordSoundEvent({ kind: eventKind, playedAt: Date.now(), method: 'html-audio' });
          } catch {
            if (!isStale()) {
              options.onAutoplayBlocked?.(true);
              recordSoundEvent({ kind: eventKind, playedAt: Date.now(), method: 'blocked' });
            }
          }
        } else if (!isStale()) {
          options.onAutoplayBlocked?.(true);
          recordSoundEvent({ kind: eventKind, playedAt: Date.now(), method: 'blocked' });
        }
      }
    }

    if (!audioStarted && !isStale()) {
      options.onAutoplayBlocked?.(true);
      recordSoundEvent({
        kind: eventKind,
        playedAt: Date.now(),
        method: 'blocked',
        assetUrl: options.preset === 'glass-chime' ? GLASS_CHIME_CALL_RINGTONE_URL : undefined,
      });

      if (typeof window !== 'undefined') {
        gestureRetryHandler = () => {
          if (isStale()) return;
          unlockAudioEngine();
          if (audioEl) {
            void audioEl
              .play()
              .then(() => {
                if (isStale()) {
                  if (audioEl) releaseAudioElement(audioEl);
                  return;
                }
                options.onAutoplayBlocked?.(false);
                recordSoundEvent({
                  kind: eventKind,
                  playedAt: Date.now(),
                  method: options.preset === 'glass-chime' ? 'mp3-html-audio' : 'html-audio',
                  assetUrl:
                    options.preset === 'glass-chime' ? GLASS_CHIME_CALL_RINGTONE_URL : undefined,
                });
              })
              .catch(() => {});
          }
        };
        window.addEventListener('pointerdown', gestureRetryHandler, { once: true, passive: true });
        window.addEventListener('keydown', gestureRetryHandler, { once: true, passive: true });
      }
    }
  }

  return cleanup;
}

export async function playRingtonePreview(
  uid: string,
  preset: RingtonePreset,
  vibrationEnabled: boolean,
  callMode: 'audio' | 'video' = 'audio'
): Promise<void> {
  stopRingtonePreview();
  const stop = await startIncomingCallRing({
    uid,
    preset,
    soundEnabled: true,
    vibrationEnabled,
    callMode,
  });
  let stopped = false;
  const finish = () => {
    if (stopped) return;
    stopped = true;
    stop();
  };
  activePreviewCleanup = finish;
  window.setTimeout(finish, 4200);
}

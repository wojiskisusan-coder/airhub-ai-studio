import { useEffect, useState } from 'react';

export interface VrtPrefs {
  enabled: boolean;
  durationMs: number;
  intervalMs: number;
  opacityFade: boolean;
}

export const DEFAULT_VRT_PREFS: VrtPrefs = {
  enabled: true,
  durationMs: 550,
  intervalMs: 3200,
  opacityFade: true,
};

const VRT_STORAGE_GLOBAL_KEY = 'airhub_vrt_prefs_v1';
const VRT_CHANGED_EVENT = 'airhub:vrt-prefs-changed';

function storageKeyForUser(uid?: string): string {
  return uid ? `${VRT_STORAGE_GLOBAL_KEY}_${uid}` : VRT_STORAGE_GLOBAL_KEY;
}

export function clampVrtDuration(ms: number): number {
  if (!Number.isFinite(ms)) return DEFAULT_VRT_PREFS.durationMs;
  return Math.max(450, Math.min(650, Math.round(ms)));
}

export function clampVrtInterval(ms: number): number {
  if (!Number.isFinite(ms)) return DEFAULT_VRT_PREFS.intervalMs;
  return Math.max(1800, Math.min(7000, Math.round(ms)));
}

export function loadVrtPrefs(uid?: string): VrtPrefs {
  if (typeof window === 'undefined') return DEFAULT_VRT_PREFS;
  try {
    const raw =
      localStorage.getItem(storageKeyForUser(uid)) ||
      localStorage.getItem(VRT_STORAGE_GLOBAL_KEY);
    if (!raw) return DEFAULT_VRT_PREFS;
    const parsed = JSON.parse(raw) as Partial<VrtPrefs>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_VRT_PREFS.enabled,
      durationMs: clampVrtDuration(Number(parsed.durationMs ?? DEFAULT_VRT_PREFS.durationMs)),
      intervalMs: clampVrtInterval(Number(parsed.intervalMs ?? DEFAULT_VRT_PREFS.intervalMs)),
      opacityFade:
        typeof parsed.opacityFade === 'boolean'
          ? parsed.opacityFade
          : DEFAULT_VRT_PREFS.opacityFade,
    };
  } catch {
    return DEFAULT_VRT_PREFS;
  }
}

export function saveVrtPrefs(uid: string | undefined, prefs: VrtPrefs): VrtPrefs {
  const normalized: VrtPrefs = {
    enabled: Boolean(prefs.enabled),
    durationMs: clampVrtDuration(prefs.durationMs),
    intervalMs: clampVrtInterval(prefs.intervalMs),
    opacityFade: Boolean(prefs.opacityFade),
  };
  if (typeof window !== 'undefined') {
    try {
      const serialized = JSON.stringify(normalized);
      localStorage.setItem(storageKeyForUser(uid), serialized);
      localStorage.setItem(VRT_STORAGE_GLOBAL_KEY, serialized);
      window.dispatchEvent(new CustomEvent(VRT_CHANGED_EVENT, { detail: normalized }));
    } catch {
      // ignore storage quota errors
    }
  }
  return normalized;
}

export function useVrtPrefs(uid?: string): VrtPrefs {
  const [prefs, setPrefs] = useState<VrtPrefs>(() => loadVrtPrefs(uid));

  useEffect(() => {
    setPrefs(loadVrtPrefs(uid));
    const onChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<VrtPrefs>).detail;
      setPrefs(detail ? detail : loadVrtPrefs(uid));
    };
    window.addEventListener(VRT_CHANGED_EVENT, onChanged);
    window.addEventListener('storage', onChanged);
    return () => {
      window.removeEventListener(VRT_CHANGED_EVENT, onChanged);
      window.removeEventListener('storage', onChanged);
    };
  }, [uid]);

  return prefs;
}

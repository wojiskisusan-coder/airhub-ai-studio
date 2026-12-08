import { ChatThemeId } from '../types/chat';

export type AirHubThemeId = 'default' | 'emerald' | 'ocean' | 'sunset' | 'midnight' | 'rose';

export interface AirHubThemeItem {
  id: AirHubThemeId;
  label: string;
  preview: string;
  isLightSurface: boolean;
  firestoreTheme: ChatThemeId;
}

export const AIRHUB_THEMES: AirHubThemeItem[] = [
  {
    id: 'default',
    label: 'Default',
    preview: 'linear-gradient(135deg,#dfe8e3,#cbd9d2)',
    isLightSurface: true,
    firestoreTheme: 'slate',
  },
  {
    id: 'emerald',
    label: 'Emerald',
    preview: 'linear-gradient(135deg,#d8f5e6,#a6dfc5)',
    isLightSurface: true,
    firestoreTheme: 'forest',
  },
  {
    id: 'ocean',
    label: 'Ocean',
    preview: 'linear-gradient(135deg,#d6e7fb,#9fc2ef)',
    isLightSurface: true,
    firestoreTheme: 'ocean',
  },
  {
    id: 'sunset',
    label: 'Sunset',
    preview: 'linear-gradient(135deg,#fde4cc,#f3b99f)',
    isLightSurface: true,
    firestoreTheme: 'warm',
  },
  {
    id: 'midnight',
    label: 'Midnight',
    preview: 'linear-gradient(135deg,#181f38,#312659)',
    isLightSurface: false,
    firestoreTheme: 'midnight',
  },
  {
    id: 'rose',
    label: 'Rose',
    preview: 'linear-gradient(135deg,#fde0e6,#efbac8)',
    isLightSurface: true,
    firestoreTheme: 'cobalt',
  },
];

export type CallBackgroundId = 'spatial' | 'telegram-pattern' | 'aurora-mesh' | 'obsidian-grid';

export interface CallBackgroundItem {
  id: CallBackgroundId;
  label: string;
  preview: string;
}

export const CALL_BACKGROUNDS: CallBackgroundItem[] = [
  {
    id: 'spatial',
    label: 'Spatial Nebula',
    preview: 'radial-gradient(circle at 30% 25%, #0f766e, #070b12 75%)',
  },
  {
    id: 'telegram-pattern',
    label: 'Pattern Mesh',
    preview: 'linear-gradient(135deg, #064e3b 0%, #0f172a 55%, #1e1b4b 100%)',
  },
  {
    id: 'aurora-mesh',
    label: 'Aurora Glow',
    preview: 'linear-gradient(135deg, #0f172a 0%, #1d4ed8 45%, #0d9488 100%)',
  },
  {
    id: 'obsidian-grid',
    label: 'Obsidian Studio',
    preview: 'linear-gradient(135deg, #090d16 0%, #1e293b 100%)',
  },
];

const CALL_BG_STORAGE_KEY = 'airhub_call_bg';
const BANGLA_FONT_STORAGE_KEY = 'airhub_bangla_font';

export type BanglaFontMode = 'auto' | 'priority';

export function loadCallBackgroundId(): CallBackgroundId {
  try {
    const raw = localStorage.getItem(CALL_BG_STORAGE_KEY);
    if (
      raw === 'spatial' ||
      raw === 'telegram-pattern' ||
      raw === 'aurora-mesh' ||
      raw === 'obsidian-grid'
    ) {
      return raw;
    }
  } catch {
    // Ignore storage errors
  }
  return 'telegram-pattern';
}

export function saveCallBackgroundId(id: CallBackgroundId): void {
  try {
    localStorage.setItem(CALL_BG_STORAGE_KEY, id);
  } catch {
    // Ignore
  }
}

export function loadBanglaFontMode(): BanglaFontMode {
  try {
    const raw = localStorage.getItem(BANGLA_FONT_STORAGE_KEY);
    if (raw === 'priority' || raw === 'auto') return raw;
  } catch {
    // Ignore
  }
  return 'auto';
}

export function applyBanglaFontMode(mode: BanglaFontMode): void {
  try {
    localStorage.setItem(BANGLA_FONT_STORAGE_KEY, mode);
    document.documentElement.setAttribute('data-bangla-font', mode);
  } catch {
    // Ignore
  }
}

export function toAirHubThemeId(value?: string | null): AirHubThemeId {
  switch (value) {
    case 'default':
    case 'emerald':
    case 'ocean':
    case 'sunset':
    case 'midnight':
    case 'rose':
      return value;
    case 'slate':
      return 'default';
    case 'forest':
      return 'emerald';
    case 'warm':
      return 'sunset';
    case 'cobalt':
      return 'rose';
    default:
      return 'default';
  }
}

export function toFirestoreThemeId(id: AirHubThemeId): ChatThemeId {
  return AIRHUB_THEMES.find((t) => t.id === id)?.firestoreTheme || 'slate';
}

export function getAirHubTheme(id?: string | null): AirHubThemeItem {
  const normalized = toAirHubThemeId(id);
  return AIRHUB_THEMES.find((t) => t.id === normalized) || AIRHUB_THEMES[0];
}

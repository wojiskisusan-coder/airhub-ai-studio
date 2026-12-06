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
    preview: 'linear-gradient(135deg,#1d2633,#253244)',
    isLightSurface: false,
    firestoreTheme: 'slate',
  },
  {
    id: 'emerald',
    label: 'Emerald',
    preview: 'linear-gradient(135deg,#d8f5e6,#bfe9d9)',
    isLightSurface: true,
    firestoreTheme: 'forest',
  },
  {
    id: 'ocean',
    label: 'Ocean',
    preview: 'linear-gradient(135deg,#d6e7fb,#b9d2f5)',
    isLightSurface: true,
    firestoreTheme: 'ocean',
  },
  {
    id: 'sunset',
    label: 'Sunset',
    preview: 'linear-gradient(135deg,#fde4cc,#f6c6b4)',
    isLightSurface: true,
    firestoreTheme: 'warm',
  },
  {
    id: 'midnight',
    label: 'Midnight',
    preview: 'linear-gradient(135deg,#1f1f3a,#3a2960)',
    isLightSurface: false,
    firestoreTheme: 'midnight',
  },
  {
    id: 'rose',
    label: 'Rose',
    preview: 'linear-gradient(135deg,#fde0e6,#f6c6d3)',
    isLightSurface: true,
    firestoreTheme: 'cobalt',
  },
];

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

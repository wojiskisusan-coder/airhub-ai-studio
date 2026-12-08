export type AppIconId =
  | 'classic'
  | 'emerald'
  | 'ocean'
  | 'sunset'
  | 'midnight'
  | 'rose'
  | 'gold';

export interface AppIconPreset {
  id: AppIconId;
  label: string;
  tagline: string;
  svgPath: string;
  png32Path: string;
  png192Path: string;
  png512Path: string;
  themeColor: string;
  gradientCss: string;
}

export const APP_ICON_PRESETS: AppIconPreset[] = [
  {
    id: 'classic',
    label: 'Messages Blue',
    tagline: 'Android Cobalt',
    svgPath: '/icon.svg',
    png32Path: '/favicon-32x32.png',
    png192Path: '/pwa-192x192.png',
    png512Path: '/pwa-512x512.png',
    themeColor: '#1A73E8',
    gradientCss: 'linear-gradient(135deg, #3B82F6, #1A73E8, #0D47A1)',
  },
  {
    id: 'emerald',
    label: 'Emerald',
    tagline: 'Signature Mint',
    svgPath: '/app-icon-emerald.svg',
    png32Path: '/app-icon-emerald-32.png',
    png192Path: '/app-icon-emerald-192.png',
    png512Path: '/app-icon-emerald-512.png',
    themeColor: '#1DAB61',
    gradientCss: 'linear-gradient(135deg, #25D366, #1DAB61, #065F46)',
  },
  {
    id: 'ocean',
    label: 'Ocean',
    tagline: 'Deep Azure',
    svgPath: '/app-icon-ocean.svg',
    png32Path: '/app-icon-ocean-32.png',
    png192Path: '/app-icon-ocean-192.png',
    png512Path: '/app-icon-ocean-512.png',
    themeColor: '#0284C7',
    gradientCss: 'linear-gradient(135deg, #38BDF8, #0284C7, #0F172A)',
  },
  {
    id: 'sunset',
    label: 'Sunset',
    tagline: 'Solar Coral',
    svgPath: '/app-icon-sunset.svg',
    png32Path: '/app-icon-sunset-32.png',
    png192Path: '/app-icon-sunset-192.png',
    png512Path: '/app-icon-sunset-512.png',
    themeColor: '#F97316',
    gradientCss: 'linear-gradient(135deg, #FBBF24, #F97316, #BE123C)',
  },
  {
    id: 'midnight',
    label: 'Midnight',
    tagline: 'Indigo Glass',
    svgPath: '/app-icon-midnight.svg',
    png32Path: '/app-icon-midnight-32.png',
    png192Path: '/app-icon-midnight-192.png',
    png512Path: '/app-icon-midnight-512.png',
    themeColor: '#312E81',
    gradientCss: 'linear-gradient(135deg, #6366F1, #312E81, #0B1120)',
  },
  {
    id: 'rose',
    label: 'Rose',
    tagline: 'Crimson Silk',
    svgPath: '/app-icon-rose.svg',
    png32Path: '/app-icon-rose-32.png',
    png192Path: '/app-icon-rose-192.png',
    png512Path: '/app-icon-rose-512.png',
    themeColor: '#E11D48',
    gradientCss: 'linear-gradient(135deg, #FB7185, #E11D48, #881337)',
  },
  {
    id: 'gold',
    label: 'Gold',
    tagline: 'Royal Amber',
    svgPath: '/app-icon-gold.svg',
    png32Path: '/app-icon-gold-32.png',
    png192Path: '/app-icon-gold-192.png',
    png512Path: '/app-icon-gold-512.png',
    themeColor: '#EAB308',
    gradientCss: 'linear-gradient(135deg, #FDE047, #EAB308, #A16207)',
  },
];

const APP_ICON_STORAGE_KEY = 'airhub_app_icon_id';
let activeManifestBlobUrl: string | null = null;

export function getSavedAppIconId(): AppIconId {
  try {
    const raw = localStorage.getItem(APP_ICON_STORAGE_KEY);
    if (APP_ICON_PRESETS.some((p) => p.id === raw)) {
      return raw as AppIconId;
    }
  } catch {
    // ignore storage errors
  }
  return 'classic';
}

export function getAppIconPreset(id?: AppIconId | null): AppIconPreset {
  return APP_ICON_PRESETS.find((p) => p.id === id) || APP_ICON_PRESETS[0];
}

export function applyAppIconAndManifest(id: AppIconId): AppIconPreset {
  const preset = getAppIconPreset(id);
  try {
    localStorage.setItem(APP_ICON_STORAGE_KEY, preset.id);
  } catch {
    // ignore storage quota
  }

  if (typeof document === 'undefined') return preset;

  const origin = window.location.origin;

  const svgLink = document.querySelector<HTMLLinkElement>('link[rel="icon"][type="image/svg+xml"]');
  if (svgLink) {
    svgLink.href = preset.svgPath;
  }
  const png32Link = document.querySelector<HTMLLinkElement>('link[rel="icon"][sizes="32x32"]');
  if (png32Link) {
    png32Link.href = preset.png32Path;
  }
  const shortcutLink = document.querySelector<HTMLLinkElement>('link[rel="shortcut icon"]');
  if (shortcutLink) {
    shortcutLink.href = preset.png32Path;
  }
  const appleLink = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
  if (appleLink) {
    appleLink.href = preset.png192Path;
  }

  const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (themeMeta) {
    const isDark = document.documentElement.classList.contains('dark');
    themeMeta.content = isDark ? '#0b141a' : preset.themeColor;
  }

  // Update dynamic Web App Manifest so installed PWA launches reflect selected icon & accent
  try {
    const manifestObj = {
      id: '/',
      name: 'AirHub',
      short_name: 'AirHub',
      description:
        'End-to-end encrypted messaging with synchronized keys, file transfers, and resilient calling.',
      theme_color: preset.themeColor,
      background_color: '#0b141a',
      display: 'standalone',
      orientation: 'portrait-primary',
      start_url: `${origin}/`,
      scope: `${origin}/`,
      icons: [
        {
          src: `${origin}${preset.png192Path}`,
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: `${origin}${preset.png512Path}`,
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: `${origin}${preset.png512Path}`,
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ],
    };

    const nextBlob = new Blob([JSON.stringify(manifestObj)], {
      type: 'application/manifest+json',
    });
    const nextUrl = URL.createObjectURL(nextBlob);
    let manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (!manifestLink) {
      manifestLink = document.createElement('link');
      manifestLink.rel = 'manifest';
      document.head.appendChild(manifestLink);
    }
    manifestLink.href = nextUrl;

    if (activeManifestBlobUrl) {
      URL.revokeObjectURL(activeManifestBlobUrl);
    }
    activeManifestBlobUrl = nextUrl;
  } catch {
    // Keep static manifest fallback
  }

  return preset;
}

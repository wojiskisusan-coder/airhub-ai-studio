/**
 * Optional external Relay backend URL (e.g. https://relay.your-domain.com) for
 * Vercel static deployments that want persistent WebSockets (/ws) and >15 MB
 * encrypted attachment relay (/api/attachments/*, /api/avatars).
 *
 * When unset (default), same-origin /api/* and /ws are used on Node/AI Studio
 * hosts, while pure static Vercel hosts gracefully fall back to Firestore
 * signaling, chunked attachments (<= 15 MB), and compact avatars.
 */
function normalizeOrigin(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?$/.test(trimmed)) {
    return trimmed;
  }
  return '';
}

const CONFIGURED_RELAY_ORIGIN = normalizeOrigin(import.meta.env.VITE_RELAY_URL);

export function getRelayOrigin(): string {
  return CONFIGURED_RELAY_ORIGIN;
}

export function hasExternalRelay(): boolean {
  return Boolean(CONFIGURED_RELAY_ORIGIN);
}

export function getRelayHttpUrl(path: string): string {
  if (!path) return path;
  if (/^https?:\/\//i.test(path) || path.startsWith('data:') || path.startsWith('blob:')) {
    return path;
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return CONFIGURED_RELAY_ORIGIN ? `${CONFIGURED_RELAY_ORIGIN}${normalizedPath}` : normalizedPath;
}

export function getRelayWsUrl(): string {
  if (CONFIGURED_RELAY_ORIGIN) {
    const wsOrigin = CONFIGURED_RELAY_ORIGIN.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
    return `${wsOrigin}/ws`;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

export function resolveMediaUrl(url?: string | null): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('/api/uploads/') && CONFIGURED_RELAY_ORIGIN) {
    return `${CONFIGURED_RELAY_ORIGIN}${trimmed}`;
  }
  return trimmed;
}

export interface GifItem {
  id: string;
  title: string;
  previewUrl: string;
  gifUrl: string;
  category?: string;
}

const GIF_PAYLOAD_PREFIX = '::airhub_gif::';

export interface EncryptedGifPayload {
  url: string;
  preview?: string;
  title?: string;
}

export function encodeGifMessage(gif: GifItem): string {
  const payload: EncryptedGifPayload = {
    url: gif.gifUrl,
    preview: gif.previewUrl !== gif.gifUrl ? gif.previewUrl : undefined,
    title: gif.title.slice(0, 80),
  };
  return `${GIF_PAYLOAD_PREFIX}${JSON.stringify(payload)}`;
}

export function parseGifMessage(text?: string | null): EncryptedGifPayload | null {
  if (!text || !text.startsWith(GIF_PAYLOAD_PREFIX)) return null;
  try {
    const parsed = JSON.parse(text.slice(GIF_PAYLOAD_PREFIX.length)) as EncryptedGifPayload;
    if (
      parsed &&
      typeof parsed.url === 'string' &&
      /^https:\/\/[a-z0-9.-]+/i.test(parsed.url)
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function formatMessagePreviewText(text?: string | null): string {
  if (!text) return '';
  const gif = parseGifMessage(text);
  if (gif) return gif.title ? `GIF · ${gif.title}` : 'GIF';
  return text;
}

export const GIF_CATEGORIES: Array<{ id: string; label: string; query: string }> = [
  { id: 'trending', label: 'Trending', query: '' },
  { id: 'reactions', label: 'Reactions', query: 'reaction' },
  { id: 'laugh', label: 'Haha', query: 'laughing funny' },
  { id: 'love', label: 'Love', query: 'love heart' },
  { id: 'celebrate', label: 'Party', query: 'celebrate party' },
  { id: 'clap', label: 'Clap', query: 'applause clap' },
  { id: 'sad', label: 'Sad', query: 'sad crying' },
  { id: 'wow', label: 'Wow', query: 'mind blown shocked' },
  { id: 'yes', label: 'Yes', query: 'thumbs up agree' },
  { id: 'dance', label: 'Dance', query: 'happy dance' },
  { id: 'gaming', label: 'Gaming', query: 'gaming gg' },
];

// Reliable built-in animated GIF fallback catalog for static/offline resilience
export const FALLBACK_GIFS: GifItem[] = [
  {
    id: 'uo6y8vuwoZI',
    title: 'Happy Happy Happy',
    previewUrl: 'https://media.tenor.com/uo6y8vuwoZIAAAAM/happy-happy-happy.gif',
    gifUrl: 'https://media1.tenor.com/m/uo6y8vuwoZIAAAAC/happy-happy-happy.gif',
    category: 'trending',
  },
  {
    id: 'nb9yRj8rHo4',
    title: 'Excited Cheer',
    previewUrl: 'https://media1.tenor.com/m/nb9yRj8rHo4AAAAC/excited-ah.gif',
    gifUrl: 'https://media1.tenor.com/m/nb9yRj8rHo4AAAAC/excited-ah.gif',
    category: 'celebrate',
  },
  {
    id: 'HXHCV0LpqN',
    title: 'Hilarious Laugh',
    previewUrl: 'https://media1.tenor.com/m/HXHCV0LpqNAAAAAC/hilarious-so-funny.gif',
    gifUrl: 'https://media1.tenor.com/m/HXHCV0LpqNAAAAAC/hilarious-so-funny.gif',
    category: 'laugh',
  },
  {
    id: 'qsvu86PKZks',
    title: 'Happy Smile',
    previewUrl: 'https://media.tenor.com/qsvu86PKZksAAAAM/happy-baby.gif',
    gifUrl: 'https://media.tenor.com/qsvu86PKZksAAAAM/happy-baby.gif',
    category: 'love',
  },
  {
    id: 'YNGCFIPfUqM',
    title: 'Happy Celebration',
    previewUrl: 'https://media.tenor.com/YNGCFIPfUqMAAAAM/happy-birthday.gif',
    gifUrl: 'https://media.tenor.com/YNGCFIPfUqMAAAAM/happy-birthday.gif',
    category: 'celebrate',
  },
  {
    id: 'Tkyfzl77pR',
    title: 'Happy Dance Reaction',
    previewUrl: 'https://cdn.otakugifs.xyz/gifs/happy/Tkyfzl77pR.gif',
    gifUrl: 'https://cdn.otakugifs.xyz/gifs/happy/Tkyfzl77pR.gif',
    category: 'dance',
  },
];

const OTAKU_REACTIONS: Record<string, string[]> = {
  trending: ['happy', 'celebrate', 'thumbsup', 'wink', 'clap', 'dance'],
  reactions: ['shocked', 'surprised', 'facepalm', 'shrug', 'smug', 'peek'],
  laugh: ['laugh', 'smile', 'evillaugh', 'wink'],
  love: ['love', 'hug', 'blush', 'airkiss'],
  celebrate: ['celebrate', 'cheers', 'yay', 'dance'],
  clap: ['clap', 'slowclap', 'thumbsup'],
  sad: ['sad', 'cry', 'sigh', 'pout'],
  wow: ['woah', 'surprised', 'confused'],
  yes: ['yes', 'thumbsup', 'brofist', 'wave'],
  dance: ['dance', 'happy', 'yay'],
  gaming: ['brofist', 'cheers', 'cool'],
};

const clientGifCache = new Map<string, GifItem[]>();

export async function searchGifs(query: string): Promise<GifItem[]> {
  const clean = query.trim().toLowerCase();
  const cacheKey = clean || '__trending__';
  const cached = clientGifCache.get(cacheKey);
  if (cached && cached.length > 0) return cached;

  // 1. Live serverless / backend Tenor catalog (thousands of GIFs across any keyword)
  try {
    const res = await fetch(
      `/api/gifs?q=${encodeURIComponent(clean)}`,
      { headers: { Accept: 'application/json' } }
    );
    if (res.ok) {
      const data = (await res.json()) as { items?: GifItem[] };
      if (Array.isArray(data.items) && data.items.length > 0) {
        clientGifCache.set(cacheKey, data.items);
        return data.items;
      }
    }
  } catch {
    // Fallback below if deployed pure static without /api
  }

  // 2. CORS-open fallback using api.otakugifs.xyz for static-only drops
  try {
    const reactions =
      OTAKU_REACTIONS[clean] ||
      (clean
        ? [clean.replace(/[^a-z]/g, ''), 'happy', 'thumbsup', 'celebrate', 'laugh']
        : OTAKU_REACTIONS.trending);
    const fetches = reactions.slice(0, 6).map(async (reaction, idx) => {
      const r = await fetch(`https://api.otakugifs.xyz/gif?reaction=${encodeURIComponent(reaction)}`);
      if (!r.ok) return null;
      const json = (await r.json()) as { url?: string };
      if (!json.url) return null;
      return {
        id: `otk_${reaction}_${idx}_${Date.now()}`,
        title: reaction.charAt(0).toUpperCase() + reaction.slice(1),
        previewUrl: json.url,
        gifUrl: json.url,
      } satisfies GifItem;
    });
    const resolved = (await Promise.all(fetches)).filter((x): x is GifItem => Boolean(x));
    if (resolved.length > 0) {
      const merged = [...resolved, ...FALLBACK_GIFS];
      clientGifCache.set(cacheKey, merged);
      return merged;
    }
  } catch {
    // Final offline curated fallback
  }

  if (!clean) return FALLBACK_GIFS;
  const filtered = FALLBACK_GIFS.filter(
    (g) => g.title.toLowerCase().includes(clean) || g.category === clean
  );
  return filtered.length > 0 ? filtered : FALLBACK_GIFS;
}

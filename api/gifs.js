/**
 * Vercel Serverless Function for live searchable GIF results across thousands
 * of animated GIFs without exposing private API keys in the client bundle.
 *
 * @param {import('http').IncomingMessage & { query?: Record<string, string | string[]> }} req
 * @param {import('http').ServerResponse} res
 */
const cache = new Map();
const CACHE_TTL_MS = 5 * 60 * 1000;

function parseTenorGifs(html) {
  const byId = new Map();
  const re = /https:\/\/media1?\.tenor\.com\/(?:m\/)?([A-Za-z0-9_-]{8,24})\/([A-Za-z0-9_.-]+)\.(gif|webp)/g;
  let match;
  while ((match = re.exec(html)) !== null) {
    const fullUrl = match[0];
    const token = match[1];
    const slug = match[2];
    const ext = match[3];
    // Strip Tenor's 6-char size suffix (e.g., AAAAC, AAAAM, AAAA1, AAAAm) to group variants
    const baseId = token.length > 6 ? token.slice(0, -6) : token;
    const suffix = token.slice(-5);

    const existing = byId.get(baseId) || {
      id: baseId,
      title: slug.replace(/[-_]+/g, ' ').trim() || 'Animated GIF',
      previewUrl: '',
      gifUrl: '',
    };

    if (ext === 'gif' && (suffix === 'AAAAC' || fullUrl.includes('/m/'))) {
      existing.gifUrl = fullUrl;
    } else if (ext === 'gif' && suffix === 'AAAAM') {
      existing.previewUrl = fullUrl;
    } else if (!existing.previewUrl) {
      existing.previewUrl = fullUrl;
    }
    if (!existing.gifUrl && ext === 'gif') {
      existing.gifUrl = fullUrl;
    }

    byId.set(baseId, existing);
  }

  return Array.from(byId.values())
    .map((item) => ({
      id: item.id,
      title: item.title,
      previewUrl: item.previewUrl || item.gifUrl,
      gifUrl: item.gifUrl || item.previewUrl,
    }))
    .filter((item) => item.gifUrl && item.gifUrl.endsWith('.gif'));
}

export default async function handler(req, res) {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');

  const urlObj = new URL(req.url || '/api/gifs', 'https://localhost');
  const rawQuery = String(urlObj.searchParams.get('q') || '').trim().slice(0, 64);
  const cacheKey = rawQuery.toLowerCase() || '__trending__';

  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    res.end(JSON.stringify({ items: cached.items, query: rawQuery }));
    return;
  }

  try {
    const slug = rawQuery
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-');
    const targetUrl = slug
      ? `https://tenor.com/search/${encodeURIComponent(slug)}-gifs`
      : 'https://tenor.com/search/trending-gifs';

    const upstream = await fetch(targetUrl, {
      headers: {
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!upstream.ok) {
      res.end(JSON.stringify({ items: [], query: rawQuery }));
      return;
    }
    const html = await upstream.text();
    const items = parseTenorGifs(html).slice(0, 48);
    cache.set(cacheKey, { items, at: Date.now() });
    if (cache.size > 200) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey) cache.delete(oldestKey);
    }
    res.end(JSON.stringify({ items, query: rawQuery }));
  } catch {
    res.end(JSON.stringify({ items: [], query: rawQuery }));
  }
}

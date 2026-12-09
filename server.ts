import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import zlib from 'zlib';
import { WebSocketServer, WebSocket } from 'ws';
import {
  authorizePushDispatch,
  dispatchPushToRecipients,
  getOrCreateVapidConfig,
  initPushStore,
  type PushNotifyBody,
  registerPushDevice,
  unregisterPushDevice,
  verifyFirebaseIdToken,
  type WebPushSubscriptionPayload,
} from './serverPush.ts';

interface PendingUpload {
  attachmentId: string;
  messageId: string;
  conversationId: string;
  senderId: string;
  recipientId: string;
  recipientIds: string[];
  fileName: string;
  mimeType: string;
  totalBytes: number;
  bytesReceived: number;
  startedAt: number;
  chunks: Map<number, Buffer>;
}

const PORT = Number(process.env.PORT || 3000);
const UPLOADS_DIR = path.resolve(process.cwd(), '.relayline-uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
initPushStore(UPLOADS_DIR);
let isProdStaticMode = false;

function getCurrentAppVersion(): { buildId: string; builtAt: string | null } {
  if (!isProdStaticMode) {
    return { buildId: 'dev', builtAt: null };
  }
  const versionFile = path.resolve(process.cwd(), 'dist', 'version.json');
  try {
    if (fs.existsSync(versionFile)) {
      const parsed = JSON.parse(fs.readFileSync(versionFile, 'utf8')) as {
        buildId?: string;
        builtAt?: string;
      };
      if (parsed.buildId) {
        return { buildId: parsed.buildId, builtAt: parsed.builtAt || null };
      }
    }
  } catch {
    // ignore invalid version.json
  }
  return { buildId: 'prod', builtAt: null };
}

const fileRegistry = new Map<string, { filePath: string; mimeType: string; fileName: string }>();
const uploads = new Map<string, PendingUpload>();

const app = express();

function isAllowedRelayOrigin(origin: string): boolean {
  const configuredRaw = process.env.ALLOWED_ORIGINS || '';
  const dynamicDefaults = [
    process.env.APP_URL,
    process.env.RELAY_BASE_URL,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
    'https://air-hub-chat.vercel.app',
    'https://air-hub-chats.vercel.app',
  ].filter((v): v is string => Boolean(v));

  if (configuredRaw.trim() === '*') {
    return true;
  }

  const patterns = [
    ...configuredRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    ...dynamicDefaults,
    'https://*.vercel.app',
    'http://localhost:*',
    'http://127.0.0.1:*',
  ];

  for (const pattern of patterns) {
    if (pattern === origin) return true;
    if (pattern.startsWith('https://*.')) {
      const suffix = pattern.slice('https://*'.length);
      if (origin.startsWith('https://') && origin.endsWith(suffix)) return true;
    }
    if (pattern.endsWith(':*')) {
      const prefix = pattern.slice(0, -1);
      if (origin.startsWith(prefix)) return true;
    }
  }
  return false;
}

app.use((_req, res, next) => {
  res.setHeader(
    'Content-Security-Policy',
    "frame-ancestors 'self' https://air-hub-chats.vercel.app https://*.vercel.app https://aistudio.google.com https://*.aistudio.google.com https://*.scf.usercontent.goog;"
  );
  next();
});

app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (origin && isAllowedRelayOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, x-chunk-index, x-file-name'
    );
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.use(express.json({ limit: '25mb' }));
app.use(
  '/api/avatars/raw',
  express.raw({ type: ['image/*', 'video/*', 'application/octet-stream'], limit: '105mb' })
);
app.use('/api/attachments/:id/chunk-bin', express.raw({ type: 'application/octet-stream', limit: '25mb' }));

// Never allow browsers or proxies to cache Service Worker scripts, manifest, or build metadata
app.use((req, res, next) => {
  if (
    req.path === '/sw.js' ||
    req.path === '/dev-sw.js' ||
    req.path === '/sw-notifications.js' ||
    req.path === '/firebase-messaging-sw.js' ||
    req.path === '/registerSW.js' ||
    req.path === '/manifest.webmanifest' ||
    req.path === '/version.json' ||
    req.path === '/index.html' ||
    req.path === '/' ||
    /^\/workbox-[^/]+\.js$/.test(req.path)
  ) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    if (
      req.path === '/sw.js' ||
      req.path === '/dev-sw.js' ||
      req.path === '/sw-notifications.js' ||
      req.path === '/firebase-messaging-sw.js'
    ) {
      res.setHeader('Service-Worker-Allowed', '/');
    }
  }
  next();
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

interface ClientMeta {
  ws: WebSocket;
  accountId?: string;
}

const clients = new Set<ClientMeta>();

function broadcastAll(event: string, payload: unknown): void {
  const frame = JSON.stringify({ event, payload });
  for (const client of clients) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(frame);
    }
  }
}

function sendToUsers(userIds: string[], event: string, payload: unknown): void {
  const allowed = new Set(userIds.filter(Boolean));
  const frame = JSON.stringify({ event, payload });
  for (const client of clients) {
    if (
      client.ws.readyState === WebSocket.OPEN &&
      client.accountId &&
      allowed.has(client.accountId)
    ) {
      client.ws.send(frame);
    }
  }
}

function getOnlineAccountIds(): string[] {
  return Array.from(
    new Set(
      Array.from(clients)
        .map((c) => c.accountId)
        .filter((id): id is string => Boolean(id))
    )
  );
}

// Health check & instant PWA version check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/version', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  res.json(getCurrentAppVersion());
});

interface GifEntry {
  id: string;
  title: string;
  previewUrl: string;
  gifUrl: string;
}

const gifSearchCache = new Map<string, { at: number; items: GifEntry[] }>();

function extractTenorGifs(html: string): GifEntry[] {
  const byId = new Map<string, GifEntry>();
  const re =
    /https:\/\/media1?\.tenor\.com\/(?:m\/)?([A-Za-z0-9_-]{8,24})\/([A-Za-z0-9_.-]+)\.(gif|webp)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null) {
    const fullUrl = match[0];
    const token = match[1];
    const slug = match[2];
    const ext = match[3];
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
    .filter((item) => Boolean(item.gifUrl) && item.gifUrl.endsWith('.gif'));
}

app.get('/api/gifs', async (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=300');
  const rawQuery = String(req.query.q || '').trim().slice(0, 64);
  const cacheKey = rawQuery.toLowerCase() || '__trending__';
  const cached = gifSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 5 * 60 * 1000) {
    res.json({ items: cached.items, query: rawQuery });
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
      headers: { 'Accept-Language': 'en-US,en;q=0.9' },
    });
    if (!upstream.ok) {
      res.json({ items: [], query: rawQuery });
      return;
    }
    const html = await upstream.text();
    const items = extractTenorGifs(html).slice(0, 48);
    gifSearchCache.set(cacheKey, { at: Date.now(), items });
    if (gifSearchCache.size > 200) {
      const oldest = gifSearchCache.keys().next().value;
      if (oldest) gifSearchCache.delete(oldest);
    }
    res.json({ items, query: rawQuery });
  } catch {
    res.json({ items: [], query: rawQuery });
  }
});

// === Authenticated Push Notification Endpoints (FCM HTTP v1 + Standard Web Push VAPID) ===

app.get('/api/push/vapid-public-key', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
  const vapid = getOrCreateVapidConfig();
  res.json({ publicKey: vapid.publicKey });
});

app.post('/api/push/register', async (req, res) => {
  const authResult = await verifyFirebaseIdToken(req.headers.authorization);
  if (!authResult.user) {
    res.status(authResult.status).json({ error: authResult.error || 'Unauthorized' });
    return;
  }

  const body = req.body as {
    tokenId?: string;
    tokenType?: 'fcm' | 'webpush' | 'hybrid';
    fcmToken?: string;
    webPushSubscription?: WebPushSubscriptionPayload;
    platform?: string;
  };

  const registered = registerPushDevice(authResult.user.uid, body || {});
  if (!registered.ok) {
    res.status(400).json({ error: registered.error || 'Invalid push registration payload' });
    return;
  }

  res.status(200).json({ ok: true });
});

app.post('/api/push/unregister', async (req, res) => {
  const authResult = await verifyFirebaseIdToken(req.headers.authorization);
  if (!authResult.user) {
    res.status(authResult.status).json({ error: authResult.error || 'Unauthorized' });
    return;
  }

  const tokenId = typeof (req.body as { tokenId?: unknown })?.tokenId === 'string'
    ? (req.body as { tokenId: string }).tokenId
    : '';
  if (!tokenId) {
    res.status(400).json({ error: 'tokenId is required' });
    return;
  }

  const removed = unregisterPushDevice(authResult.user.uid, tokenId);
  res.status(200).json({ ok: true, removed });
});

app.post('/api/push/notify', async (req, res) => {
  const authResult = await verifyFirebaseIdToken(req.headers.authorization);
  if (!authResult.user || !authResult.idToken) {
    res.status(authResult.status).json({ error: authResult.error || 'Unauthorized' });
    return;
  }

  const body = (req.body || {}) as PushNotifyBody;
  const authz = await authorizePushDispatch(authResult.user.uid, authResult.idToken, body);
  if (!authz.ok) {
    res.status(authz.status).json({ error: authz.error || 'Forbidden' });
    return;
  }

  const result = await dispatchPushToRecipients(
    authResult.user.uid,
    authz.allowedRecipients,
    body
  );
  res.status(200).json({
    ok: true,
    sent: result.sent,
    pruned: result.pruned,
    attemptedDevices: result.attemptedDevices,
  });
});

app.post('/api/account-suspension-email', async (req, res) => {
  const authResult = await verifyFirebaseIdToken(req.headers.authorization);
  if (!authResult.user) {
    res.status(authResult.status).json({ error: authResult.error || 'Unauthorized' });
    return;
  }

  const email = authResult.user.email || '';
  if (!email || !authResult.user.emailVerified) {
    res.status(200).json({ ok: true, sent: false, reason: 'no_verified_email' });
    return;
  }

  const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
  const mailFrom = (process.env.MAIL_FROM || 'AirHub Security <onboarding@resend.dev>').trim();
  if (!resendApiKey) {
    res.status(200).json({ ok: true, sent: false, reason: 'email_provider_not_configured' });
    return;
  }

  const rawName = typeof req.body?.displayName === 'string' ? req.body.displayName.trim().slice(0, 60) : '';
  const displayName = rawName || 'AirHub Member';

  try {
    const emailResp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: mailFrom,
        to: [email],
        subject: 'Action Required: Your AirHub account has been suspended',
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #0f172a;">
            <h2 style="margin: 0 0 12px; font-size: 20px;">Your AirHub account is suspended</h2>
            <p style="margin: 0 0 12px; font-size: 14px; line-height: 1.6;">Hi ${displayName.replace(/[<>&"']/g, '')},</p>
            <p style="margin: 0 0 12px; font-size: 14px; line-height: 1.6;">
              To prevent automated spam and protect verified members, all AirHub accounts must submit a mobile number for Super Admin approval within 3 days of creation.
            </p>
            <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.6;">
              Because your account did not verify a phone number within 3 days, messaging and calling have been temporarily suspended. Sign in to AirHub and submit your mobile number for administrator approval to restore full access.
            </p>
            <p style="margin: 0; font-size: 12px; color: #64748b;">AirHub Account Security</p>
          </div>
        `,
        text: `Hi ${displayName},\n\nYour AirHub account has been temporarily suspended because no mobile number was approved within 3 days.\n\nSign in to AirHub and submit your mobile number for Super Admin approval to restore full messaging and calling access.\n\nAirHub Account Security`,
      }),
    });
    if (!emailResp.ok) {
      res.status(200).json({ ok: true, sent: false, reason: 'email_dispatch_failed' });
      return;
    }
    res.status(200).json({ ok: true, sent: true });
  } catch {
    res.status(200).json({ ok: true, sent: false, reason: 'email_dispatch_error' });
  }
});

// Upload custom avatar / group photo or animated video (up to 100 MB raw or 15 MB base64)
app.post('/api/avatars', async (req, res) => {
  const authResult = await verifyFirebaseIdToken(req.headers.authorization);
  if (!authResult.user) {
    res.status(authResult.status).json({ error: authResult.error || 'Unauthorized' });
    return;
  }

  const { dataBase64, mimeType, fileName } = req.body as {
    dataBase64?: string;
    mimeType?: string;
    fileName?: string;
  };
  if (
    !dataBase64 ||
    !mimeType ||
    (!mimeType.startsWith('image/') && !mimeType.startsWith('video/'))
  ) {
    res.status(400).json({ error: 'Valid image or video file is required' });
    return;
  }

  const buffer = Buffer.from(dataBase64, 'base64');
  if (buffer.byteLength === 0 || buffer.byteLength > 100 * 1024 * 1024) {
    res.status(400).json({ error: 'Avatar must be under 100 MB' });
    return;
  }

  const fileId = `avatar_${crypto.randomUUID()}`;
  const filePath = path.join(UPLOADS_DIR, fileId);
  fs.writeFileSync(filePath, buffer);
  fileRegistry.set(fileId, {
    filePath,
    mimeType,
    fileName: (fileName || (mimeType.startsWith('video/') ? 'avatar.webm' : 'avatar.png')).slice(
      0,
      120
    ),
  });

  res.status(201).json({ avatarUrl: `/api/uploads/${fileId}` });
});

app.post('/api/avatars/raw', async (req, res) => {
  const authResult = await verifyFirebaseIdToken(req.headers.authorization);
  if (!authResult.user) {
    res.status(authResult.status).json({ error: authResult.error || 'Unauthorized' });
    return;
  }

  const mimeType = String(req.headers['content-type'] || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (
    !Buffer.isBuffer(req.body) ||
    req.body.byteLength === 0 ||
    (!mimeType.startsWith('image/') && !mimeType.startsWith('video/'))
  ) {
    res.status(400).json({ error: 'Valid image or video binary body is required' });
    return;
  }
  if (req.body.byteLength > 100 * 1024 * 1024) {
    res.status(400).json({ error: 'Avatar must be under 100 MB' });
    return;
  }

  const rawName = typeof req.headers['x-file-name'] === 'string' ? req.headers['x-file-name'] : '';
  const fileId = `avatar_${crypto.randomUUID()}`;
  const filePath = path.join(UPLOADS_DIR, fileId);
  fs.writeFileSync(filePath, req.body);
  fileRegistry.set(fileId, {
    filePath,
    mimeType,
    fileName: (rawName || (mimeType.startsWith('video/') ? 'avatar.webm' : 'avatar.png')).slice(
      0,
      120
    ),
  });

  res.status(201).json({ avatarUrl: `/api/uploads/${fileId}` });
});

// Instant Attachment Init: broadcasts 'attachment:started' immediately to sender & recipients
app.post('/api/attachments/init', (req, res) => {
  const {
    attachmentId,
    messageId,
    conversationId,
    senderId,
    recipientId,
    recipientIds,
    fileName,
    mimeType,
    totalBytes,
  } = req.body as {
    attachmentId?: string;
    messageId?: string;
    conversationId?: string;
    senderId?: string;
    recipientId?: string;
    recipientIds?: string[];
    fileName?: string;
    mimeType?: string;
    totalBytes?: number;
  };

  const targetIds = Array.isArray(recipientIds)
    ? recipientIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : recipientId
    ? [recipientId]
    : [];

  if (!senderId || targetIds.length === 0 || !fileName || typeof totalBytes !== 'number') {
    res.status(400).json({ error: 'Missing attachment metadata' });
    return;
  }

  const primaryRecipient = recipientId || targetIds[0];
  const attId = attachmentId || `att_${crypto.randomUUID().slice(0, 12)}`;
  const msgId = messageId || `msg_${crypto.randomUUID().slice(0, 12)}`;
  const convId = conversationId || [senderId, primaryRecipient].sort().join('__');

  const uploadRecord: PendingUpload = {
    attachmentId: attId,
    messageId: msgId,
    conversationId: convId,
    senderId,
    recipientId: primaryRecipient,
    recipientIds: targetIds,
    fileName: fileName.slice(0, 180),
    mimeType: mimeType || 'application/octet-stream',
    totalBytes: Math.max(1, totalBytes),
    bytesReceived: 0,
    startedAt: Date.now(),
    chunks: new Map(),
  };

  uploads.set(attId, uploadRecord);

  const startedPayload = {
    attachmentId: attId,
    messageId: msgId,
    conversationId: convId,
    senderId,
    recipientId: primaryRecipient,
    recipientIds: targetIds,
    fileName: uploadRecord.fileName,
    mimeType: uploadRecord.mimeType,
    totalBytes: uploadRecord.totalBytes,
    bytesTransferred: 0,
    progress: 1,
    speedBps: 0,
    createdAtMs: Date.now(),
  };

  sendToUsers([senderId, ...targetIds], 'attachment:started', startedPayload);
  res.status(201).json(startedPayload);
});

function handleIncomingChunk(id: string, chunkIndex: number, chunkBuf: Buffer, res: express.Response): void {
  const upload = uploads.get(id);
  if (!upload) {
    res.status(404).json({ error: 'Upload session not found' });
    return;
  }

  if (!upload.chunks.has(chunkIndex)) {
    upload.bytesReceived = Math.min(upload.totalBytes, upload.bytesReceived + chunkBuf.byteLength);
  }
  upload.chunks.set(chunkIndex, chunkBuf);

  const elapsedSec = Math.max(0.05, (Date.now() - upload.startedAt) / 1000);
  const speedBps = Math.round(upload.bytesReceived / elapsedSec);
  const progress = Math.min(99, Math.max(2, Math.round((upload.bytesReceived / upload.totalBytes) * 100)));

  sendToUsers([upload.senderId, ...upload.recipientIds], 'attachment:progress', {
    attachmentId: id,
    messageId: upload.messageId,
    conversationId: upload.conversationId,
    senderId: upload.senderId,
    recipientId: upload.recipientId,
    bytesTransferred: upload.bytesReceived,
    totalBytes: upload.totalBytes,
    progress,
    speedBps,
  });

  res.json({ progress, bytesTransferred: upload.bytesReceived, speedBps });
}

// Raw binary encrypted chunk upload
app.post('/api/attachments/:id/chunk-bin', (req, res) => {
  const chunkIndex = Number(req.header('x-chunk-index'));
  if (!Number.isFinite(chunkIndex) || !Buffer.isBuffer(req.body)) {
    res.status(400).json({ error: 'x-chunk-index header and binary body required' });
    return;
  }
  handleIncomingChunk(req.params.id, chunkIndex, req.body, res);
});

// Complete upload & persist encrypted payload to disk
app.post('/api/attachments/:id/complete', (req, res) => {
  const { id } = req.params;
  const upload = uploads.get(id);
  if (!upload) {
    res.status(404).json({ error: 'Upload session not found' });
    return;
  }

  const orderedIndices = Array.from(upload.chunks.keys()).sort((a, b) => a - b);
  const fullBuffer = Buffer.concat(orderedIndices.map((idx) => upload.chunks.get(idx)!));
  const storedId = `blob_${crypto.randomUUID()}`;
  const filePath = path.join(UPLOADS_DIR, storedId);
  fs.writeFileSync(filePath, fullBuffer);

  fileRegistry.set(storedId, {
    filePath,
    mimeType: 'application/octet-stream',
    fileName: upload.fileName,
  });

  const fileUrl = `/api/uploads/${storedId}`;
  const targets = [upload.senderId, ...upload.recipientIds];
  const payload = {
    attachmentId: id,
    messageId: upload.messageId,
    conversationId: upload.conversationId,
    senderId: upload.senderId,
    recipientId: upload.recipientId,
    fileUrl,
    totalBytes: upload.totalBytes,
  };
  uploads.delete(id);

  sendToUsers(targets, 'attachment:complete', payload);
  res.json(payload);
});

// Cancel / fail upload
app.post('/api/attachments/:id/fail', (req, res) => {
  const { id } = req.params;
  const upload = uploads.get(id);
  if (!upload) {
    res.status(404).json({ error: 'Upload session not found' });
    return;
  }
  const errorMessage = (req.body as { errorMessage?: string })?.errorMessage || 'Transfer cancelled';
  const targets = [upload.senderId, ...upload.recipientIds];
  const messageId = upload.messageId;
  const conversationId = upload.conversationId;
  const senderId = upload.senderId;
  const recipientId = upload.recipientId;
  uploads.delete(id);

  sendToUsers(targets, 'attachment:error', {
    attachmentId: id,
    messageId,
    conversationId,
    senderId,
    recipientId,
    errorMessage,
  });
  res.json({ ok: true });
});

// Serve stored encrypted attachment bytes or uploaded avatar
app.get('/api/uploads/:id', (req, res) => {
  const safeId = path.basename(req.params.id);
  const registryItem = fileRegistry.get(safeId);
  const fallbackPath = path.join(UPLOADS_DIR, safeId);
  const filePath = registryItem?.filePath || (fs.existsSync(fallbackPath) ? fallbackPath : null);

  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).send('File not found');
    return;
  }

  res.setHeader('Content-Type', registryItem?.mimeType || 'application/octet-stream');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(filePath);
});

// Explicit endpoint to serve the Android Companion App APK binary directly with correct headers
app.get('/airhub-lite-debug.apk', (req, res) => {
  const distApk = path.resolve(process.cwd(), 'dist', 'airhub-lite-debug.apk');
  const publicApk = path.resolve(process.cwd(), 'public', 'airhub-lite-debug.apk');
  const targetPath = fs.existsSync(distApk) ? distApk : fs.existsSync(publicApk) ? publicApk : null;

  if (!targetPath) {
    res.status(404).send('APK file not found');
    return;
  }

  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.setHeader('Content-Disposition', 'attachment; filename="airhub-lite-debug.apk"');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(targetPath);
});

// WebSocket handler for presence, typing indicators, WebRTC multi-party signaling, and transfer progress sync
wss.on('connection', (ws) => {
  const meta: ClientMeta = { ws };
  clients.add(meta);

  try {
    ws.send(JSON.stringify({ event: 'server:version', payload: getCurrentAppVersion() }));
  } catch {
    // ignore initial version push failure
  }

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString()) as { event?: string; payload?: Record<string, unknown> };
      if (!msg.event) return;

      if (msg.event === 'presence:hello' && typeof msg.payload?.accountId === 'string') {
        meta.accountId = msg.payload.accountId;
        broadcastAll('presence:update', { onlineAccounts: getOnlineAccountIds() });
      } else if (msg.event === 'presence:bye') {
        meta.accountId = undefined;
        broadcastAll('presence:update', { onlineAccounts: getOnlineAccountIds() });
      } else if (msg.event === 'typing:state' && meta.accountId) {
        const targetId = typeof msg.payload?.targetId === 'string' ? msg.payload.targetId : null;
        const activity = msg.payload?.activity === 'recording' ? 'recording' : 'typing';
        const targetIds = Array.isArray(msg.payload?.targetIds)
          ? (msg.payload.targetIds as unknown[]).filter((id): id is string => typeof id === 'string')
          : null;
        if (targetIds && targetIds.length > 0) {
          sendToUsers(
            targetIds.filter((id) => id !== meta.accountId),
            'typing:state',
            {
              accountId: meta.accountId,
              targetId,
              activity,
              groupId: typeof msg.payload?.groupId === 'string' ? msg.payload.groupId : null,
            }
          );
        } else if (targetId) {
          sendToUsers([targetId], 'typing:state', {
            accountId: meta.accountId,
            targetId,
            activity,
          });
        } else if (typeof msg.payload?.peerId === 'string') {
          sendToUsers([msg.payload.peerId], 'typing:state', {
            accountId: meta.accountId,
            targetId: null,
            activity,
          });
        }
      } else if (msg.event === 'rtc:signal' && meta.accountId) {
        const targetId = typeof msg.payload?.targetId === 'string' ? msg.payload.targetId : '';
        const targetIds = Array.isArray(msg.payload?.targetIds)
          ? (msg.payload.targetIds as unknown[]).filter(
              (id): id is string => typeof id === 'string' && id !== meta.accountId
            )
          : [];
        const recipients = targetIds.length > 0 ? targetIds : targetId ? [targetId] : [];
        if (recipients.length > 0) {
          sendToUsers(recipients, 'rtc:signal', {
            ...msg.payload,
            fromId: meta.accountId,
          });
        }
      } else if (
        (msg.event === 'attachment:started' ||
          msg.event === 'attachment:progress' ||
          msg.event === 'attachment:complete' ||
          msg.event === 'attachment:error') &&
        meta.accountId
      ) {
        const recipientIds = Array.isArray(msg.payload?.recipientIds)
          ? (msg.payload.recipientIds as unknown[]).filter((id): id is string => typeof id === 'string')
          : typeof msg.payload?.recipientId === 'string'
          ? [msg.payload.recipientId]
          : [];
        if (recipientIds.length > 0) {
          sendToUsers([meta.accountId, ...recipientIds], msg.event, {
            ...msg.payload,
            senderId: meta.accountId,
          });
        }
      } else if (msg.event === 'presence:ping' || msg.event === 'ping') {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ event: 'pong', payload: { ts: Date.now() } }));
        }
      }
    } catch {
      // ignore invalid frames
    }
  });

  ws.on('close', () => {
    clients.delete(meta);
    broadcastAll('presence:update', { onlineAccounts: getOnlineAccountIds() });
  });
});

function getStaticContentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.js' || ext === '.mjs') return 'application/javascript; charset=utf-8';
  if (ext === '.css') return 'text/css; charset=utf-8';
  if (ext === '.html') return 'text/html; charset=utf-8';
  if (ext === '.json') return 'application/json; charset=utf-8';
  if (ext === '.webmanifest') return 'application/manifest+json; charset=utf-8';
  if (ext === '.svg') return 'image/svg+xml';
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.ico') return 'image/x-icon';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.mp3') return 'audio/mpeg';
  return 'application/octet-stream';
}

interface CompressedAsset {
  raw: Buffer;
  gzip: Buffer;
  br: Buffer;
  contentType: string;
  immutable: boolean;
}

function buildCompressedAssetMap(distDir: string): Map<string, CompressedAsset> {
  const cache = new Map<string, CompressedAsset>();
  const compressibleExts = new Set(['.js', '.mjs', '.css', '.html', '.json', '.webmanifest', '.svg']);

  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!compressibleExts.has(ext)) continue;
        const raw = fs.readFileSync(fullPath);
        const relUrl = '/' + path.relative(distDir, fullPath).replace(/\\/g, '/');
        cache.set(relUrl, {
          raw,
          gzip: zlib.gzipSync(raw, { level: 6 }),
          br: zlib.brotliCompressSync(raw, {
            params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
          }),
          contentType: getStaticContentType(fullPath),
          immutable: relUrl.startsWith('/assets/'),
        });
      }
    }
  };

  walk(distDir);
  return cache;
}

function sendCompressedAsset(
  req: express.Request,
  res: express.Response,
  asset: CompressedAsset
): void {
  const accept = String(req.headers['accept-encoding'] || '');
  res.setHeader('Content-Type', asset.contentType);
  res.setHeader('Vary', 'Accept-Encoding');
  res.setHeader(
    'Cache-Control',
    asset.immutable
      ? 'public, max-age=31536000, immutable'
      : 'no-store, no-cache, must-revalidate'
  );

  if (accept.includes('br')) {
    res.setHeader('Content-Encoding', 'br');
    res.send(asset.br);
  } else if (accept.includes('gzip')) {
    res.setHeader('Content-Encoding', 'gzip');
    res.send(asset.gzip);
  } else {
    res.send(asset.raw);
  }
}

async function start(): Promise<void> {
  const distDir = path.resolve(process.cwd(), 'dist');
  const hasDistBuild = fs.existsSync(path.join(distDir, 'index.html'));
  const forceDev = process.argv.includes('--dev');
  const useProdStatic =
    hasDistBuild && (!forceDev || process.env.NODE_ENV === 'production');
  isProdStaticMode = useProdStatic;

  if (!useProdStatic) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (result?.code) {
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
          const patched = result.code.replace(
            'transport.connect(createHMRHandler(handleMessage));',
            'transport.send = async () => {}; transport.invoke = async () => {}; transport.connect = async () => {}; /* HMR disabled: no-op transport */'
          );
          res.send(patched);
          return;
        }
      } catch {
        // fall through to vite.middlewares
      }
      next();
    });

    app.use(vite.middlewares);
  } else {
    const compressedAssets = buildCompressedAssetMap(distDir);
    const indexAsset = compressedAssets.get('/index.html');

    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      if (req.path.startsWith('/api/') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      const key = req.path === '/' ? '/index.html' : req.path;
      const hit = compressedAssets.get(key);
      if (hit) {
        sendCompressedAsset(req, res, hit);
        return;
      }
      next();
    });

    app.use(
      express.static(distDir, {
        maxAge: '1y',
        immutable: true,
        index: false,
      })
    );

    app.get('*', (req, res) => {
      if (indexAsset) {
        sendCompressedAsset(req, res, indexAsset);
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(
      `AirHub server listening on http://0.0.0.0:${PORT} (${useProdStatic ? 'production' : 'dev'})`
    );
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

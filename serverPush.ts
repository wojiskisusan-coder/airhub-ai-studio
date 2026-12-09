import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface VerifiedFirebaseUser {
  uid: string;
  email?: string;
  emailVerified: boolean;
}

export interface WebPushSubscriptionPayload {
  endpoint: string;
  keys?: {
    p256dh?: string;
    auth?: string;
  };
}

export interface StoredPushDeviceRecord {
  uid: string;
  tokenId: string;
  tokenType: 'fcm' | 'webpush' | 'hybrid';
  fcmToken?: string;
  webPushSubscription?: {
    endpoint: string;
    keys: {
      p256dh: string;
      auth: string;
    };
  };
  platform: string;
  updatedAtMs: number;
}

export interface PushNotifyBody {
  kind?: 'message' | 'group-message' | 'call';
  eventType?:
    | 'msg:new'
    | 'call:ringing'
    | 'call:cancelled'
    | 'call:ended'
    | 'call:expired'
    | 'call:missed';
  eventId?: string;
  recipientUids?: string[];
  conversationId?: string;
  groupId?: string;
  groupName?: string;
  callId?: string;
  mode?: 'audio' | 'video';
  expiresAtMs?: number;
  senderDisplayName?: string;
}

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

interface ServiceAccountCreds {
  client_email: string;
  private_key: string;
  project_id?: string;
  token_uri?: string;
}

interface PersistedVapidKeys {
  publicKey: string;
  privateJwk: crypto.JsonWebKey;
}

interface JwkCacheEntry {
  keys: Map<string, crypto.KeyObject>;
  expiresAtMs: number;
}

const GOOGLE_SECURETOKEN_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let cachedAppletConfig: FirebaseAppletConfig | null = null;
let jwkCache: JwkCacheEntry | null = null;
let fcmAccessTokenCache: { token: string; expiresAtMs: number } | null = null;
let vapidState: { publicKey: string; privateKey: crypto.KeyObject; subject: string } | null = null;

const deviceRegistry = new Map<string, StoredPushDeviceRecord>();
let registryFilePath = '';
let uploadsDirPath = '';

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str: string): Buffer {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

function loadFirebaseAppletConfig(): FirebaseAppletConfig {
  if (cachedAppletConfig) return cachedAppletConfig;
  let projectId = (process.env.FIREBASE_PROJECT_ID || '').trim();
  let firestoreDatabaseId = (process.env.FIRESTORE_DATABASE_ID || '').trim();

  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Partial<FirebaseAppletConfig>;
      if (!projectId && parsed.projectId) projectId = parsed.projectId;
      if (!firestoreDatabaseId && parsed.firestoreDatabaseId) {
        firestoreDatabaseId = parsed.firestoreDatabaseId;
      }
    }
  } catch {
    // Fallback below
  }

  cachedAppletConfig = {
    projectId: projectId || 'gen-lang-client-0843911933',
    firestoreDatabaseId: firestoreDatabaseId || '(default)',
  };
  return cachedAppletConfig;
}

function registryKey(uid: string, tokenId: string): string {
  return `${uid}::${tokenId}`;
}

function flushDeviceRegistry(): void {
  if (!registryFilePath) return;
  try {
    const tmpPath = `${registryFilePath}.tmp`;
    const list = Array.from(deviceRegistry.values());
    fs.writeFileSync(tmpPath, JSON.stringify(list, null, 2), 'utf8');
    fs.renameSync(tmpPath, registryFilePath);
  } catch (err) {
    console.warn('[push] Failed to persist push token registry:', err);
  }
}

export function initPushStore(uploadsDir: string): void {
  uploadsDirPath = uploadsDir;
  registryFilePath = path.join(uploadsDir, 'push-tokens.json');
  try {
    if (fs.existsSync(registryFilePath)) {
      const parsed = JSON.parse(fs.readFileSync(registryFilePath, 'utf8')) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (
            item &&
            typeof item === 'object' &&
            typeof (item as StoredPushDeviceRecord).uid === 'string' &&
            typeof (item as StoredPushDeviceRecord).tokenId === 'string'
          ) {
            const rec = item as StoredPushDeviceRecord;
            deviceRegistry.set(registryKey(rec.uid, rec.tokenId), rec);
          }
        }
      }
    }
  } catch (err) {
    console.warn('[push] Unable to load existing push-tokens.json, starting fresh:', err);
  }
}

function loadServiceAccountCreds(): ServiceAccountCreds | null {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ServiceAccountCreds>;
    if (
      typeof parsed.client_email === 'string' &&
      typeof parsed.private_key === 'string' &&
      parsed.client_email &&
      parsed.private_key
    ) {
      return {
        client_email: parsed.client_email,
        private_key: parsed.private_key.replace(/\\n/g, '\n'),
        project_id: parsed.project_id,
        token_uri: parsed.token_uri || 'https://oauth2.googleapis.com/token',
      };
    }
  } catch (err) {
    console.error('[push] FIREBASE_SERVICE_ACCOUNT_JSON is malformed JSON:', err);
  }
  return null;
}

async function getFcmOAuthToken(creds: ServiceAccountCreds): Promise<string | null> {
  const now = Date.now();
  if (fcmAccessTokenCache && fcmAccessTokenCache.expiresAtMs - 60_000 > now) {
    return fcmAccessTokenCache.token;
  }

  const nowSec = Math.floor(now / 1000);
  const headerB64 = toBase64Url(Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claimB64 = toBase64Url(
    Buffer.from(
      JSON.stringify({
        iss: creds.client_email,
        scope:
          'https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/datastore',
        aud: creds.token_uri || 'https://oauth2.googleapis.com/token',
        iat: nowSec,
        exp: nowSec + 3600,
      })
    )
  );
  const signingInput = `${headerB64}.${claimB64}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(signingInput), creds.private_key);
  const assertion = `${signingInput}.${toBase64Url(sig)}`;

  try {
    const res = await fetch(creds.token_uri || 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      console.error(`[push] OAuth2 token exchange failed (${res.status}):`, txt.slice(0, 240));
      return null;
    }
    const json = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!json.access_token) return null;
    fcmAccessTokenCache = {
      token: json.access_token,
      expiresAtMs: now + (json.expires_in || 3600) * 1000,
    };
    return json.access_token;
  } catch (err) {
    console.error('[push] OAuth2 token fetch failed:', err);
    return null;
  }
}

export function getOrCreateVapidConfig(): {
  publicKey: string;
  privateKey: crypto.KeyObject;
  subject: string;
} {
  if (vapidState) return vapidState;

  const subject = (process.env.VAPID_SUBJECT || 'mailto:notifications@airhub.local').trim();
  const envPub = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || '').trim();

  if (envPub && envPriv) {
    try {
      const pubRaw = fromBase64Url(envPub);
      const privRaw = fromBase64Url(envPriv);
      if (pubRaw.length === 65 && pubRaw[0] === 0x04 && privRaw.length === 32) {
        const jwk: crypto.JsonWebKey = {
          kty: 'EC',
          crv: 'P-256',
          x: toBase64Url(pubRaw.subarray(1, 33)),
          y: toBase64Url(pubRaw.subarray(33, 65)),
          d: toBase64Url(privRaw),
        };
        const privateKey = crypto.createPrivateKey({ key: jwk, format: 'jwk' });
        vapidState = { publicKey: envPub, privateKey, subject };
        return vapidState;
      }
    } catch (err) {
      console.warn('[push] Invalid env VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY, checking persisted keys:', err);
    }
  }

  const vapidPath = uploadsDirPath ? path.join(uploadsDirPath, 'vapid-keys.json') : '';
  if (vapidPath && fs.existsSync(vapidPath)) {
    try {
      const persisted = JSON.parse(fs.readFileSync(vapidPath, 'utf8')) as PersistedVapidKeys;
      if (persisted.publicKey && persisted.privateJwk) {
        const privateKey = crypto.createPrivateKey({ key: persisted.privateJwk, format: 'jwk' });
        vapidState = { publicKey: persisted.publicKey, privateKey, subject };
        return vapidState;
      }
    } catch {
      // Regenerate below
    }
  }

  const { publicKey: pubObj, privateKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const pubJwk = pubObj.export({ format: 'jwk' }) as crypto.JsonWebKey;
  const privJwk = privateKey.export({ format: 'jwk' }) as crypto.JsonWebKey;
  const xBuf = fromBase64Url(pubJwk.x!);
  const yBuf = fromBase64Url(pubJwk.y!);
  const rawPub = Buffer.concat([Buffer.from([0x04]), xBuf, yBuf]);
  const publicKey = toBase64Url(rawPub);

  if (vapidPath) {
    try {
      fs.writeFileSync(vapidPath, JSON.stringify({ publicKey, privateJwk: privJwk }, null, 2));
    } catch {
      // ignore write failures
    }
  }

  vapidState = { publicKey, privateKey, subject };
  return vapidState;
}

async function fetchGoogleSecureTokenJwks(forceRefresh = false): Promise<Map<string, crypto.KeyObject>> {
  const now = Date.now();
  if (!forceRefresh && jwkCache && jwkCache.expiresAtMs > now) {
    return jwkCache.keys;
  }

  const res = await fetch(GOOGLE_SECURETOKEN_JWKS_URL);
  if (!res.ok) {
    throw new Error(`Unable to load Google JWKS (${res.status})`);
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlSec = maxAgeMatch ? Math.min(3600, Math.max(60, Number(maxAgeMatch[1]))) : 1800;

  const body = (await res.json()) as { keys?: Array<crypto.JsonWebKey & { kid?: string }> };
  const map = new Map<string, crypto.KeyObject>();
  for (const jwk of body.keys || []) {
    if (jwk.kid) {
      map.set(jwk.kid, crypto.createPublicKey({ key: jwk, format: 'jwk' }));
    }
  }
  jwkCache = { keys: map, expiresAtMs: now + ttlSec * 1000 };
  return map;
}

export async function verifyFirebaseIdToken(
  authHeader: string | undefined
): Promise<{ user?: VerifiedFirebaseUser; idToken?: string; status: number; error?: string }> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { status: 401, error: 'Missing Bearer authentication token' };
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    return { status: 401, error: 'Malformed JWT' };
  }

  let header: { alg?: string; kid?: string };
  let payload: {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
    firebase?: { sign_in_provider?: string };
  };

  try {
    header = JSON.parse(fromBase64Url(parts[0]).toString('utf8')) as typeof header;
    payload = JSON.parse(fromBase64Url(parts[1]).toString('utf8')) as typeof payload;
  } catch {
    return { status: 401, error: 'Invalid JWT encoding' };
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return { status: 401, error: 'Unsupported JWT algorithm or key id' };
  }

  const { projectId } = loadFirebaseAppletConfig();
  const nowSec = Math.floor(Date.now() / 1000);

  if (
    payload.aud !== projectId ||
    payload.iss !== `https://securetoken.google.com/${projectId}` ||
    typeof payload.sub !== 'string' ||
    !payload.sub ||
    payload.sub.length > 128
  ) {
    return { status: 403, error: 'Token project or subject mismatch' };
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    return { status: 401, error: 'Authentication token expired' };
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    return { status: 401, error: 'Token issued-at invalid' };
  }
  if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300) {
    return { status: 401, error: 'Token auth_time invalid' };
  }
  if (
    payload.firebase?.sign_in_provider !== 'anonymous' &&
    payload.firebase?.sign_in_provider !== 'password' &&
    payload.email &&
    !payload.email_verified
  ) {
    return { status: 403, error: 'Verified account email required' };
  }

  try {
    let keyMap = await fetchGoogleSecureTokenJwks(false);
    let pubKey = keyMap.get(header.kid);
    if (!pubKey) {
      keyMap = await fetchGoogleSecureTokenJwks(true);
      pubKey = keyMap.get(header.kid);
    }
    if (!pubKey) {
      return { status: 401, error: 'Unknown signing key' };
    }

    const signingInput = Buffer.from(`${parts[0]}.${parts[1]}`);
    const signature = fromBase64Url(parts[2]);
    const validSig = crypto.verify('RSA-SHA256', signingInput, pubKey, signature);
    if (!validSig) {
      return { status: 401, error: 'Invalid JWT signature' };
    }
  } catch (err) {
    console.error('[push] Token verification error:', err);
    return { status: 503, error: 'Authentication verification service temporarily unavailable' };
  }

  return {
    status: 200,
    idToken,
    user: {
      uid: payload.sub,
      email: payload.email,
      emailVerified: Boolean(payload.email_verified),
    },
  };
}

function readFirestoreString(field: unknown): string | undefined {
  if (!field || typeof field !== 'object') return undefined;
  const v = (field as { stringValue?: unknown }).stringValue;
  return typeof v === 'string' ? v : undefined;
}

function readFirestoreInteger(field: unknown): number | undefined {
  if (!field || typeof field !== 'object') return undefined;
  const v = (field as { integerValue?: unknown }).integerValue;
  if (typeof v === 'string' || typeof v === 'number') {
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function readFirestoreStringArray(field: unknown): string[] {
  if (!field || typeof field !== 'object') return [];
  const vals = (field as { arrayValue?: { values?: Array<{ stringValue?: unknown }> } }).arrayValue
    ?.values;
  if (!Array.isArray(vals)) return [];
  return vals
    .map((entry) => (typeof entry?.stringValue === 'string' ? entry.stringValue : ''))
    .filter(Boolean);
}

async function fetchFirestoreDocumentViaBearer(
  collectionPath: string,
  docId: string,
  idToken: string
): Promise<{ status: number; fields?: Record<string, unknown> }> {
  const { projectId, firestoreDatabaseId } = loadFirebaseAppletConfig();
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/${collectionPath}/${encodeURIComponent(
    docId
  )}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!res.ok) {
    return { status: res.status };
  }
  const body = (await res.json()) as { fields?: Record<string, unknown> };
  return { status: 200, fields: body.fields || {} };
}

export async function authorizePushDispatch(
  callerUid: string,
  idToken: string,
  body: PushNotifyBody
): Promise<{ ok: boolean; status: number; error?: string; allowedRecipients: string[] }> {
  const requestedRecipients = Array.isArray(body.recipientUids)
    ? Array.from(
        new Set(
          body.recipientUids.filter(
            (id): id is string => typeof id === 'string' && id.length > 0 && id !== callerUid
          )
        )
      )
    : [];

  if (requestedRecipients.length === 0) {
    return { ok: false, status: 400, error: 'At least one recipient is required', allowedRecipients: [] };
  }

  try {
    if (body.kind === 'call') {
      if (!body.callId || !/^[a-zA-Z0-9_-]{4,64}$/.test(body.callId)) {
        return { ok: false, status: 400, error: 'Invalid callId', allowedRecipients: [] };
      }
      const docRes = await fetchFirestoreDocumentViaBearer('calls', body.callId, idToken);
      if (docRes.status !== 200 || !docRes.fields) {
        return { ok: false, status: 403, error: 'Call session not accessible', allowedRecipients: [] };
      }
      const callerId = readFirestoreString(docRes.fields.callerId);
      const calleeId = readFirestoreString(docRes.fields.calleeId);
      const callStatus = readFirestoreString(docRes.fields.status);
      const expiresAtMs = readFirestoreInteger(docRes.fields.expiresAtMs);
      const participants = Array.from(
        new Set([
          ...(callerId ? [callerId] : []),
          ...(calleeId ? [calleeId] : []),
          ...readFirestoreStringArray(docRes.fields.participantIds),
        ])
      );
      if (!participants.includes(callerUid)) {
        return { ok: false, status: 403, error: 'Caller is not a participant in this call', allowedRecipients: [] };
      }
      if (body.eventType === 'call:ringing') {
        if (callStatus === 'ended') {
          return { ok: false, status: 409, error: 'Call has already ended', allowedRecipients: [] };
        }
        if (expiresAtMs && Date.now() > expiresAtMs) {
          return { ok: false, status: 410, error: 'Call invitation expired', allowedRecipients: [] };
        }
      }
      const participantSet = new Set(participants);
      const allowedRecipients = requestedRecipients.filter((id) => participantSet.has(id));
      if (allowedRecipients.length === 0) {
        return { ok: false, status: 403, error: 'No authorized call recipients', allowedRecipients: [] };
      }
      return { ok: true, status: 200, allowedRecipients };
    }

    if (body.kind === 'group-message') {
      if (!body.groupId || !/^[a-zA-Z0-9_-]{4,64}$/.test(body.groupId)) {
        return { ok: false, status: 400, error: 'Invalid groupId', allowedRecipients: [] };
      }
      const docRes = await fetchFirestoreDocumentViaBearer('groups', body.groupId, idToken);
      if (docRes.status !== 200 || !docRes.fields) {
        return { ok: false, status: 403, error: 'Group not accessible', allowedRecipients: [] };
      }
      const members = readFirestoreStringArray(docRes.fields.memberIds);
      if (!members.includes(callerUid)) {
        return { ok: false, status: 403, error: 'Not a member of target group', allowedRecipients: [] };
      }
      const memberSet = new Set(members);
      const allowedRecipients = requestedRecipients.filter((id) => memberSet.has(id));
      if (allowedRecipients.length === 0) {
        return { ok: false, status: 403, error: 'No authorized group recipients', allowedRecipients: [] };
      }
      return { ok: true, status: 200, allowedRecipients };
    }

    // Direct 1:1 message
    if (!body.conversationId || !/^[a-zA-Z0-9_-]{6,200}$/.test(body.conversationId)) {
      return { ok: false, status: 400, error: 'Invalid conversationId', allowedRecipients: [] };
    }
    const docRes = await fetchFirestoreDocumentViaBearer('conversations', body.conversationId, idToken);
    if (docRes.status !== 200 || !docRes.fields) {
      return { ok: false, status: 403, error: 'Conversation not accessible', allowedRecipients: [] };
    }
    const participants = Array.from(
      new Set([
        ...readFirestoreStringArray(docRes.fields.participants),
        ...[
          readFirestoreString(docRes.fields.participantA),
          readFirestoreString(docRes.fields.participantB),
        ].filter((x): x is string => Boolean(x)),
      ])
    );
    if (!participants.includes(callerUid)) {
      return { ok: false, status: 403, error: 'Not a participant in conversation', allowedRecipients: [] };
    }
    const partSet = new Set(participants);
    const allowedRecipients = requestedRecipients.filter((id) => partSet.has(id));
    if (allowedRecipients.length === 0) {
      return { ok: false, status: 403, error: 'No authorized conversation recipients', allowedRecipients: [] };
    }
    return { ok: true, status: 200, allowedRecipients };
  } catch (err) {
    console.error('[push] Firestore authorization check failed:', err);
    return { ok: false, status: 503, error: 'Unable to authorize push request', allowedRecipients: [] };
  }
}

function normalizePlatform(raw?: string): 'android' | 'web' {
  const val = (raw || '').trim().toLowerCase();
  if (val === 'android' || val.startsWith('android')) return 'android';
  return 'web';
}

export function registerPushDevice(
  uid: string,
  input: {
    tokenId?: string;
    tokenType?: 'fcm' | 'webpush' | 'hybrid';
    fcmToken?: string;
    webPushSubscription?: WebPushSubscriptionPayload;
    platform?: string;
  }
): { ok: boolean; error?: string } {
  const tokenId = typeof input.tokenId === 'string' ? input.tokenId.trim() : '';
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(tokenId)) {
    return { ok: false, error: 'Invalid device tokenId' };
  }

  const fcmToken =
    typeof input.fcmToken === 'string' && input.fcmToken.trim().length > 10
      ? input.fcmToken.trim().slice(0, 4096)
      : undefined;

  let webPushSub: StoredPushDeviceRecord['webPushSubscription'];
  if (input.webPushSubscription && typeof input.webPushSubscription.endpoint === 'string') {
    const endpoint = input.webPushSubscription.endpoint.trim();
    const p256dh = input.webPushSubscription.keys?.p256dh?.trim() || '';
    const auth = input.webPushSubscription.keys?.auth?.trim() || '';
    if (endpoint.startsWith('https://') && p256dh.length > 20 && auth.length > 8) {
      webPushSub = {
        endpoint: endpoint.slice(0, 2048),
        keys: { p256dh: p256dh.slice(0, 256), auth: auth.slice(0, 128) },
      };
    }
  }

  if (!fcmToken && !webPushSub) {
    return { ok: false, error: 'At least one FCM token or Web Push subscription is required' };
  }

  // Reassign physical browser endpoints/tokens cleanly if another account signed in on this device
  for (const [key, rec] of deviceRegistry.entries()) {
    if (rec.uid === uid) continue;
    const sameFcm = fcmToken && rec.fcmToken === fcmToken;
    const sameEndpoint = webPushSub && rec.webPushSubscription?.endpoint === webPushSub.endpoint;
    if (sameFcm || sameEndpoint) {
      deviceRegistry.delete(key);
    }
  }

  const tokenType: StoredPushDeviceRecord['tokenType'] =
    fcmToken && webPushSub ? 'hybrid' : fcmToken ? 'fcm' : 'webpush';

  deviceRegistry.set(registryKey(uid, tokenId), {
    uid,
    tokenId,
    tokenType,
    fcmToken,
    webPushSubscription: webPushSub,
    platform: normalizePlatform(input.platform),
    updatedAtMs: Date.now(),
  });
  flushDeviceRegistry();
  return { ok: true };
}

export function unregisterPushDevice(uid: string, tokenId: string): boolean {
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(tokenId)) return false;
  const deleted = deviceRegistry.delete(registryKey(uid, tokenId));
  if (deleted) {
    flushDeviceRegistry();
  }
  return deleted;
}

export function getPushDevicesForUser(uid: string): StoredPushDeviceRecord[] {
  const out: StoredPushDeviceRecord[] = [];
  for (const rec of deviceRegistry.values()) {
    if (rec.uid === uid) out.push(rec);
  }
  return out;
}

async function fetchFirestorePushDevicesForUser(
  creds: ServiceAccountCreds,
  uid: string
): Promise<StoredPushDeviceRecord[]> {
  const accessToken = await getFcmOAuthToken(creds);
  if (!accessToken) return [];
  const { projectId, firestoreDatabaseId } = loadFirebaseAppletConfig();
  const targetProject = creds.project_id || projectId;
  const listUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    targetProject
  )}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/users/${encodeURIComponent(
    uid
  )}/pushTokens?pageSize=30`;

  try {
    const res = await fetch(listUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return [];
    const body = (await res.json()) as {
      documents?: Array<{ name?: string; fields?: Record<string, unknown> }>;
    };
    const out: StoredPushDeviceRecord[] = [];
    for (const docItem of body.documents || []) {
      const fields = docItem.fields;
      if (!fields) continue;
      const docNameId = docItem.name ? docItem.name.split('/').pop() || '' : '';
      const tokenId = readFirestoreString(fields.id) || docNameId;
      const fcmToken = readFirestoreString(fields.fcmToken);
      const endpoint = readFirestoreString(fields.webPushEndpoint);
      const p256dh = readFirestoreString(fields.webPushP256dh);
      const auth = readFirestoreString(fields.webPushAuth);
      const platform = normalizePlatform(readFirestoreString(fields.platform));
      const tokenTypeRaw = readFirestoreString(fields.tokenType);
      const tokenType: StoredPushDeviceRecord['tokenType'] =
        tokenTypeRaw === 'fcm' || tokenTypeRaw === 'webpush' || tokenTypeRaw === 'hybrid'
          ? tokenTypeRaw
          : fcmToken && endpoint
          ? 'hybrid'
          : fcmToken
          ? 'fcm'
          : 'webpush';

      if (!tokenId || (!fcmToken && !(endpoint && p256dh && auth))) continue;

      out.push({
        uid,
        tokenId,
        tokenType,
        fcmToken,
        webPushSubscription:
          endpoint && p256dh && auth
            ? { endpoint, keys: { p256dh, auth } }
            : undefined,
        platform,
        updatedAtMs: Date.now(),
      });
    }
    return out;
  } catch {
    return [];
  }
}

function getAppOriginBaseUrl(): string {
  const raw = (process.env.APP_URL || process.env.RELAY_BASE_URL || 'https://air-hub-chats.vercel.app')
    .trim()
    .replace(/\/+$/, '');
  return raw || 'https://air-hub-chats.vercel.app';
}

function buildSanitizedPushData(callerUid: string, body: PushNotifyBody): Record<string, string> {
  const kind = body.kind || 'message';
  const eventType = body.eventType || (kind === 'call' ? 'call:ringing' : 'msg:new');
  const senderLabel = (body.senderDisplayName || 'AirHub Contact').slice(0, 64);
  const appOrigin = getAppOriginBaseUrl();

  if (kind === 'call') {
    const isVideo = body.mode === 'video';
    const callId = String(body.callId || '');
    const chatId = body.groupId ? String(body.groupId) : callerUid;
    const isCancelledOrEnded =
      eventType === 'call:cancelled' ||
      eventType === 'call:ended' ||
      eventType === 'call:expired';
    const title =
      eventType === 'call:missed'
        ? `Missed ${isVideo ? 'video' : 'voice'} call`
        : isCancelledOrEnded
        ? 'Call ended'
        : `Incoming ${isVideo ? 'Video' : 'Voice'} Call`;
    const callerTitle = body.groupName ? `${senderLabel} · ${body.groupName}` : senderLabel;
    const messageBody =
      eventType === 'call:missed'
        ? `Missed call from ${callerTitle}`
        : `${callerTitle} is calling you on AirHub`;
    const type =
      eventType === 'call:ringing'
        ? 'incoming_call'
        : eventType === 'call:missed'
        ? 'missed_call'
        : 'call_ended';
    const relativeUrl = callId
      ? `/?callId=${encodeURIComponent(callId)}`
      : '/?section=calls';

    return {
      type,
      kind: 'call',
      eventType,
      eventId: String(body.eventId || `call:${callId || crypto.randomUUID()}`),
      callId,
      callType: isVideo ? 'video' : 'audio',
      callerName: callerTitle,
      chatId,
      peerUid: callerUid,
      mode: isVideo ? 'video' : 'audio',
      expiresAtMs: String(body.expiresAtMs || Date.now() + 30_000),
      title,
      body: messageBody,
      section: 'calls',
      url: relativeUrl,
      targetUrl: `${appOrigin}${relativeUrl}`,
      sentAtMs: String(Date.now()),
    };
  }

  // Zero plaintext message content in push payloads (E2EE confidentiality)
  const isGroup = kind === 'group-message';
  const groupName = (body.groupName || '').slice(0, 64);
  const title = isGroup && groupName ? `${senderLabel} · ${groupName}` : senderLabel;
  const chatId = isGroup
    ? String(body.groupId || '')
    : String(body.conversationId || callerUid);
  const relativeUrl =
    isGroup && body.groupId
      ? `/?group=${encodeURIComponent(body.groupId)}`
      : `/?chatId=${encodeURIComponent(callerUid)}`;

  return {
    type: 'new_message',
    kind,
    eventType: 'msg:new',
    eventId: String(body.eventId || `msg:${crypto.randomUUID()}`),
    callId: '',
    callType: '',
    callerName: senderLabel,
    chatId,
    peerUid: isGroup ? '' : callerUid,
    groupId: isGroup ? String(body.groupId || '') : '',
    title,
    body: isGroup ? 'New encrypted group message' : 'New encrypted message',
    section: 'chats',
    url: relativeUrl,
    targetUrl: `${appOrigin}${relativeUrl}`,
    sentAtMs: String(Date.now()),
  };
}

function hmacSha256(key: Buffer, data: Buffer): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function encryptAes128GcmWebPush(
  plaintext: Buffer,
  uaPublicKeyB64: string,
  authSecretB64: string
): Buffer {
  const uaPublic = fromBase64Url(uaPublicKeyB64);
  const authSecret = fromBase64Url(authSecretB64);
  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
    throw new Error('Invalid client P-256 public key');
  }
  if (authSecret.length !== 16) {
    throw new Error('Invalid client auth secret');
  }

  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey(undefined, 'uncompressed');
  const sharedSecret = ecdh.computeSecret(uaPublic);
  const salt = crypto.randomBytes(16);

  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0', 'utf8'), uaPublic, asPublic]);
  const prkKey = hmacSha256(authSecret, sharedSecret);
  const ikm = hmacSha256(prkKey, Buffer.concat([keyInfo, Buffer.from([0x01])]));

  const prk = hmacSha256(salt, ikm);
  const cek = hmacSha256(
    prk,
    Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0', 'utf8'), Buffer.from([0x01])])
  ).subarray(0, 16);
  const nonce = hmacSha256(
    prk,
    Buffer.concat([Buffer.from('Content-Encoding: nonce\0', 'utf8'), Buffer.from([0x01])])
  ).subarray(0, 12);

  const rsBuf = Buffer.alloc(4);
  rsBuf.writeUInt32BE(4096, 0);
  const header = Buffer.concat([salt, rsBuf, Buffer.from([asPublic.length]), asPublic]);

  const paddedPlaintext = Buffer.concat([plaintext, Buffer.from([0x02])]);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const encrypted = Buffer.concat([cipher.update(paddedPlaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return Buffer.concat([header, encrypted, authTag]);
}

function createVapidAuthHeader(
  endpointUrl: string,
  vapid: { publicKey: string; privateKey: crypto.KeyObject; subject: string }
): string {
  const parsed = new URL(endpointUrl);
  const aud = `${parsed.protocol}//${parsed.host}`;
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const headerB64 = toBase64Url(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payloadB64 = toBase64Url(
    Buffer.from(JSON.stringify({ aud, exp, sub: vapid.subject }))
  );
  const signingInput = `${headerB64}.${payloadB64}`;
  const sig = crypto.sign('sha256', Buffer.from(signingInput), {
    key: vapid.privateKey,
    dsaEncoding: 'ieee-p1363',
  });
  const jwt = `${signingInput}.${toBase64Url(sig)}`;
  return `vapid t=${jwt}, k=${vapid.publicKey}`;
}

async function sendViaFcmHttpV1(
  creds: ServiceAccountCreds,
  fcmToken: string,
  data: Record<string, string>,
  isHighPriority: boolean,
  ttlSeconds: number,
  isAndroidPlatform: boolean
): Promise<'ok' | 'unregistered' | 'error'> {
  const accessToken = await getFcmOAuthToken(creds);
  if (!accessToken) return 'error';

  const { projectId } = loadFirebaseAppletConfig();
  const targetProject = creds.project_id || projectId;
  const url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(
    targetProject
  )}/messages:send`;

  // Data-only message (no notification field) so Android FirebaseMessagingService wakes device even in Doze mode
  const messagePayload: Record<string, unknown> = isAndroidPlatform
    ? {
        token: fcmToken,
        data,
        android: {
          priority: 'HIGH',
          ttl: data.kind === 'call' ? '30s' : `${ttlSeconds}s`,
        },
      }
    : {
        token: fcmToken,
        data,
        android: {
          priority: isHighPriority ? 'HIGH' : 'NORMAL',
          ttl: `${ttlSeconds}s`,
        },
        webpush: {
          headers: {
            Urgency: isHighPriority ? 'high' : 'normal',
            TTL: String(ttlSeconds),
          },
          fcm_options: {
            link: data.url || '/',
          },
        },
      };

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: messagePayload,
    }),
  });

  if (res.ok) return 'ok';
  const errText = await res.text().catch(() => '');
  if (
    res.status === 404 ||
    errText.includes('UNREGISTERED') ||
    errText.includes('registration token is not a valid FCM registration token')
  ) {
    return 'unregistered';
  }
  console.warn(`[push] FCM HTTP v1 failed (${res.status}):`, errText.slice(0, 240));
  return 'error';
}

async function sendViaWebPushVapid(
  sub: NonNullable<StoredPushDeviceRecord['webPushSubscription']>,
  data: Record<string, string>,
  isHighPriority: boolean,
  ttlSeconds: number
): Promise<'ok' | 'gone' | 'error'> {
  const vapid = getOrCreateVapidConfig();
  const encryptedBody = encryptAes128GcmWebPush(
    Buffer.from(JSON.stringify({ data }), 'utf8'),
    sub.keys.p256dh,
    sub.keys.auth
  );
  const authHeader = createVapidAuthHeader(sub.endpoint, vapid);

  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      TTL: String(ttlSeconds),
      Urgency: isHighPriority ? 'high' : 'normal',
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
    },
    body: new Uint8Array(encryptedBody),
  });

  if (res.ok || res.status === 201 || res.status === 202) return 'ok';
  if (res.status === 404 || res.status === 410) return 'gone';

  const errText = await res.text().catch(() => '');
  console.warn(`[push] WebPush failed (${res.status}):`, errText.slice(0, 200));
  return 'error';
}

export async function dispatchPushToRecipients(
  callerUid: string,
  recipientUids: string[],
  body: PushNotifyBody
): Promise<{ sent: number; pruned: number; attemptedDevices: number }> {
  const data = buildSanitizedPushData(callerUid, body);
  const isCallEvent = data.kind === 'call';
  const isHighPriority = isCallEvent;
  const ttlSeconds = isCallEvent ? 30 : 86_400;
  const fcmCreds = loadServiceAccountCreds();

  let sent = 0;
  let pruned = 0;
  let attemptedDevices = 0;
  let registryDirty = false;

  for (const uid of recipientUids) {
    const mergedByTokenId = new Map<string, StoredPushDeviceRecord>();
    for (const dev of getPushDevicesForUser(uid)) {
      mergedByTokenId.set(dev.tokenId, dev);
    }
    if (fcmCreds) {
      const firestoreDevices = await fetchFirestorePushDevicesForUser(fcmCreds, uid);
      for (const fdev of firestoreDevices) {
        if (!mergedByTokenId.has(fdev.tokenId)) {
          mergedByTokenId.set(fdev.tokenId, fdev);
        } else {
          const existing = mergedByTokenId.get(fdev.tokenId)!;
          mergedByTokenId.set(fdev.tokenId, {
            ...existing,
            platform: fdev.platform || existing.platform,
            fcmToken: existing.fcmToken || fdev.fcmToken,
            webPushSubscription: existing.webPushSubscription || fdev.webPushSubscription,
          });
        }
      }
    }

    const devices = Array.from(mergedByTokenId.values());
    for (const dev of devices) {
      attemptedDevices += 1;
      let deliveredForDevice = false;
      const isAndroidPlatform = normalizePlatform(dev.platform) === 'android';

      if (fcmCreds && dev.fcmToken) {
        const res = await sendViaFcmHttpV1(
          fcmCreds,
          dev.fcmToken,
          data,
          isHighPriority,
          ttlSeconds,
          isAndroidPlatform
        );
        if (res === 'ok') {
          sent += 1;
          deliveredForDevice = true;
        } else if (res === 'unregistered') {
          dev.fcmToken = undefined;
          registryDirty = true;
          pruned += 1;
        }
      }

      if (!deliveredForDevice && dev.webPushSubscription) {
        const res = await sendViaWebPushVapid(
          dev.webPushSubscription,
          data,
          isHighPriority,
          ttlSeconds
        );
        if (res === 'ok') {
          sent += 1;
          deliveredForDevice = true;
        } else if (res === 'gone') {
          dev.webPushSubscription = undefined;
          registryDirty = true;
          pruned += 1;
        }
      }

      if (!dev.fcmToken && !dev.webPushSubscription) {
        deviceRegistry.delete(registryKey(dev.uid, dev.tokenId));
        registryDirty = true;
      }
    }
  }

  if (registryDirty) {
    flushDeviceRegistry();
  }

  return { sent, pruned, attemptedDevices };
}

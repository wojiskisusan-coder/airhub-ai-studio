import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AccountStatus,
  AccountType,
  AvailabilityStatus,
  BADGE_TIER_CONFIG,
  BadgeTier,
  CallEndReason,
  CallSessionDoc,
  ChatThemeId,
  ConversationDoc,
  ConversationRequestStatus,
  DecryptedGroupMessage,
  DecryptedMessage,
  DEFAULT_GROUP_PERMISSIONS,
  GroupDoc,
  GroupKind,
  GroupPermissions,
  GUEST_SESSION_TTL_MS,
  PHONE_VERIFICATION_GRACE_MS,
  PhoneShareGrant,
  PublicKeyJwk,
  ReplyQuote,
  SUPER_ADMIN_EMAIL,
  StatusUpdateDoc,
  SyncedPrivateKeyJwk,
  UserPrivateAccount,
  UserPublicProfile,
} from '../types/chat';
import {
  auth,
  BLUEPRINT_LIMITS,
  db,
  formatAppError,
  handleFirestoreError,
  makeConversationId,
  normalizeHandle,
  OperationType,
} from './firebase';
import {
  base64ToBytes,
  bytesToBase64,
  decryptBytes,
  dedupePublicKeys,
  dedupeSyncedPrivateKeys,
  deriveConversationAesKey,
  encryptBytes,
  encryptText,
  generateGroupSymmetricKeyBase64,
  importGroupSymmetricAesKey,
} from './e2ee';
import { dispatchBackgroundPush } from './fcmClient';
import {
  getRelayHttpUrl,
  getRelayWsUrl,
  hasExternalRelay,
  resolveMediaUrl,
} from './relayConfig';
import {
  guestCreateGroup,
  guestCreateStatus,
  guestDeleteDirectMessage,
  guestDeleteGroupMessage,
  guestDeleteStatus,
  guestEditDirectMessage,
  guestEditGroupMessage,
  guestSendDirectMessage,
  guestSendGroupMessage,
  guestToggleConversationPin,
  guestToggleDirectReaction,
  guestToggleGroupPin,
  guestToggleGroupReaction,
  guestUpdateGroupProfile,
  guestUpsertDirectAttachmentMessage,
  guestUpsertGroupAttachmentMessage,
  isLocalGuestModeActive,
  updateLocalGuestProfile,
} from './guestSession';

export type RealtimeEventHandler = (event: string, payload: unknown) => void;

export class RealtimeClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private pongTimeoutTimer: number | null = null;
  private accountId: string | null = null;
  private handlers = new Set<RealtimeEventHandler>();
  private shouldReconnect = true;
  private onlineAccounts = new Set<string>();
  private consecutiveFailures = 0;
  private openedOnce = false;
  private wasDisconnected = false;
  private wakeListenersBound = false;

  private clearPongTimeout(): void {
    if (this.pongTimeoutTimer !== null) {
      window.clearTimeout(this.pongTimeoutTimer);
      this.pongTimeoutTimer = null;
    }
  }

  private probeConnectionOrReconnect(timeoutMs = 4500): void {
    if (!this.shouldReconnect || !this.accountId) return;
    if (navigator.onLine === false) return;

    if (!this.ws || this.ws.readyState === WebSocket.CLOSED || this.ws.readyState === WebSocket.CLOSING) {
      this.consecutiveFailures = 0;
      this.connect(this.accountId);
      return;
    }

    if (this.ws.readyState === WebSocket.OPEN) {
      const socket = this.ws;
      this.clearPongTimeout();
      this.send('presence:ping', { ts: Date.now() });
      this.pongTimeoutTimer = window.setTimeout(() => {
        if (this.ws === socket) {
          // Dead half-open TCP socket after Wi-Fi/cellular handoff — force clean close & reconnect
          try {
            socket.close(4000, 'ping-timeout');
          } catch {
            // ignore
          }
        }
      }, timeoutMs);
    }
  }

  private ensureWakeListeners(): void {
    if (this.wakeListenersBound || typeof window === 'undefined') return;
    this.wakeListenersBound = true;

    window.addEventListener('online', () => {
      this.consecutiveFailures = 0;
      this.probeConnectionOrReconnect(3500);
    });
    window.addEventListener('offline', () => {
      this.clearPongTimeout();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this.probeConnectionOrReconnect(4500);
      }
    });

    // React immediately when Android switches between Wi-Fi and mobile data
    const navConnection = (
      navigator as Navigator & {
        connection?: EventTarget;
      }
    ).connection;
    if (navConnection && typeof navConnection.addEventListener === 'function') {
      navConnection.addEventListener('change', () => {
        this.consecutiveFailures = 0;
        this.probeConnectionOrReconnect(3000);
      });
    }
  }

  private startHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
    }
    this.heartbeatTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.probeConnectionOrReconnect(8000);
      }
    }, 25_000);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.clearPongTimeout();
  }

  isConnected(): boolean {
    return Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
  }

  areAllOnline(uids: string[]): boolean {
    if (!this.isConnected() || uids.length === 0) return false;
    return uids.every((id) => this.onlineAccounts.has(id));
  }

  connect(accountId?: string): void {
    if (accountId) this.accountId = accountId;
    this.shouldReconnect = true;
    this.ensureWakeListeners();

    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      if (this.ws.readyState === WebSocket.OPEN && this.accountId) {
        this.send('presence:hello', { accountId: this.accountId });
      }
      return;
    }

    let wsUrl: string;
    try {
      wsUrl = getRelayWsUrl();
    } catch {
      return;
    }

    let openedThisAttempt = false;
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      openedThisAttempt = true;
      const isReconnect = this.openedOnce && this.wasDisconnected;
      this.openedOnce = true;
      this.wasDisconnected = false;
      this.consecutiveFailures = 0;
      this.startHeartbeat();
      if (this.accountId) {
        this.send('presence:hello', { accountId: this.accountId });
      }
      this.emitLocal('ws:connected', { connected: true, reconnected: isReconnect });
      if (isReconnect) {
        this.emitLocal('ws:reconnected', { ts: Date.now() });
      }
    };

    ws.onmessage = (evt) => {
      this.clearPongTimeout();
      try {
        const parsed = JSON.parse(evt.data as string) as { event: string; payload: unknown };
        if (parsed.event === 'pong') return;
        if (parsed.event === 'presence:update') {
          const list = (parsed.payload as { onlineAccounts?: unknown })?.onlineAccounts;
          if (Array.isArray(list)) {
            this.onlineAccounts = new Set(list.filter((x): x is string => typeof x === 'string'));
          }
        }
        this.emitLocal(parsed.event, parsed.payload);
      } catch {
        // ignore invalid frames
      }
    };

    ws.onerror = () => {
      // handled cleanly by onclose reconnect
    };

    ws.onclose = () => {
      if (this.ws === ws) {
        this.ws = null;
      }
      this.stopHeartbeat();
      this.onlineAccounts.clear();
      if (this.openedOnce) {
        this.wasDisconnected = true;
      }
      this.emitLocal('ws:disconnected', { connected: false });
      if (!this.shouldReconnect) return;

      if (!openedThisAttempt) {
        this.consecutiveFailures += 1;
      }

      // On static hosts (e.g. Vercel without VITE_RELAY_URL), avoid spamming failed /ws requests.
      if (!hasExternalRelay() && !this.openedOnce && this.consecutiveFailures >= 2) {
        return;
      }

      const baseDelay = Math.min(30_000, 1200 * Math.pow(2, Math.min(4, this.consecutiveFailures)));
      const jitter = Math.floor(Math.random() * 450);
      if (this.reconnectTimer) window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = window.setTimeout(() => this.connect(), baseDelay + jitter);
    };
  }

  setAccount(accountId: string | null): void {
    this.accountId = accountId;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      if (accountId) {
        this.send('presence:hello', { accountId });
      } else {
        this.send('presence:bye', {});
      }
    }
  }

  send(event: string, payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ event, payload }));
    }
  }

  subscribe(handler: RealtimeEventHandler): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  private emitLocal(event: string, payload: unknown): void {
    for (const h of this.handlers) {
      h(event, payload);
    }
  }

  disconnect(): void {
    this.shouldReconnect = false;
    this.stopHeartbeat();
    this.onlineAccounts.clear();
    if (this.reconnectTimer) window.clearTimeout(this.reconnectTimer);
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}

export const realtimeClient = new RealtimeClient();

export function isSuperAdminEmail(email?: string | null): boolean {
  return Boolean(email && email.trim().toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase());
}

function sanitizeSkills(skills?: string[]): string[] {
  if (!Array.isArray(skills)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of skills) {
    const clean = s.trim().slice(0, BLUEPRINT_LIMITS.SKILL_MAX);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= BLUEPRINT_LIMITS.SKILLS_MAX_COUNT) break;
  }
  return out;
}

function isLikelyImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true;
  return /\.(png|jpe?g|webp|gif|avif|bmp|heic|heif)$/i.test(file.name || '');
}

async function compressImageToCompactDataUrl(
  file: File,
  maxLength = Math.min(BLUEPRINT_LIMITS.AVATAR_URL_MAX, 120000)
): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to decode selected image file'));
      el.src = objectUrl;
    });

    const natW = img.naturalWidth || img.width || 512;
    const natH = img.naturalHeight || img.height || 512;
    const sizes = [512, 384, 256, 192, 128, 96];
    const mimes = ['image/webp', 'image/jpeg'];
    const qualities = [0.86, 0.78, 0.68, 0.56, 0.42];

    for (const dim of sizes) {
      const targetDim = Math.min(dim, Math.max(natW, natH, 96));
      const canvas = document.createElement('canvas');
      canvas.width = targetDim;
      canvas.height = targetDim;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      const minSide = Math.min(natW, natH);
      const sx = Math.max(0, (natW - minSide) / 2);
      const sy = Math.max(0, (natH - minSide) / 2);

      for (const mime of mimes) {
        ctx.clearRect(0, 0, targetDim, targetDim);
        if (mime === 'image/jpeg') {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, targetDim, targetDim);
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, targetDim, targetDim);

        for (const q of qualities) {
          const dataUrl = canvas.toDataURL(mime, q);
          if (dataUrl.startsWith(`data:${mime}`) && dataUrl.length <= maxLength) {
            return dataUrl;
          }
        }
      }
    }
    throw new Error('Unable to optimize image for storage. Please choose a JPEG, PNG, or WebP photo.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function uploadCustomAvatar(file: File): Promise<string> {
  if (!isLikelyImageFile(file)) {
    throw new Error('Please select a valid image file (PNG, JPG, WebP, or GIF)');
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('Image must be under 12 MB');
  }

  // Only attempt relay disk upload when an explicit persistent relay is configured;
  // otherwise store an optimized HD WebP/JPEG data URL synced natively in Firestore across all servers/devices.
  if (hasExternalRelay()) {
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      if (bytes.byteLength <= 4.5 * 1024 * 1024) {
        const res = await fetch(getRelayHttpUrl('/api/avatars'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dataBase64: bytesToBase64(bytes),
            mimeType: file.type || 'image/png',
            fileName: file.name || 'avatar.png',
          }),
        });
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.includes('application/json')) {
          const data = (await res.json()) as { avatarUrl?: string };
          if (data.avatarUrl) {
            return data.avatarUrl;
          }
        }
      }
    } catch {
      // Fall back seamlessly to optimized Firestore HD data URL
    }
  }

  return compressImageToCompactDataUrl(file);
}

export async function createUserAccountDocs(params: {
  uid: string;
  email: string;
  displayName: string;
  handle: string;
  accountType?: AccountType;
  role: string;
  company?: string;
  industry?: string;
  skills?: string[];
  website?: string;
  openToCollab?: boolean;
  location: string;
  bio: string;
  avatarUrl?: string;
  accentColor: string;
  publicKeyJwk: PublicKeyJwk;
  e2eeSyncedKey?: SyncedPrivateKeyJwk;
  isGuest?: boolean;
  phoneNumber?: string;
  phoneVerified?: boolean;
}): Promise<void> {
  const cleanName = params.displayName.trim().slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX);
  if (!cleanName) throw new Error('Display name is required');
  const cleanHandle = normalizeHandle(params.handle, cleanName);
  const cleanAccent = BLUEPRINT_LIMITS.ACCENT_COLOR_PATTERN.test(params.accentColor)
    ? params.accentColor
    : '#2563EB';
  const superAdmin = !params.isGuest && isSuperAdminEmail(params.email);
  const nowMs = Date.now();
  const isGuest = Boolean(params.isGuest);
  const phoneVerified = !isGuest && Boolean(params.phoneVerified && params.phoneNumber);

  const publicDoc: Record<string, unknown> = {
    uid: params.uid,
    displayName: cleanName,
    handle: cleanHandle,
    accountType: params.accountType || 'personal',
    role: params.role.trim().slice(0, BLUEPRINT_LIMITS.ROLE_MAX),
    company: (params.company || '').trim().slice(0, BLUEPRINT_LIMITS.COMPANY_MAX),
    industry: (params.industry || '').trim().slice(0, BLUEPRINT_LIMITS.INDUSTRY_MAX),
    skills: sanitizeSkills(params.skills),
    website: (params.website || '').trim().slice(0, BLUEPRINT_LIMITS.WEBSITE_MAX),
    openToCollab: Boolean(params.openToCollab),
    location: params.location.trim().slice(0, BLUEPRINT_LIMITS.LOCATION_MAX),
    bio: params.bio.trim().slice(0, BLUEPRINT_LIMITS.BIO_MAX),
    availability: 'available' as AvailabilityStatus,
    accentColor: cleanAccent,
    isGuest,
    phoneVerified,
    accountStatus: 'active' as AccountStatus,
    publicKeyJwk: params.publicKeyJwk,
    publicKeyHistory: dedupePublicKeys([params.publicKeyJwk]),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (isGuest) {
    publicDoc.guestExpiresAtMs = nowMs + GUEST_SESSION_TTL_MS;
  }

  if (superAdmin) {
    publicDoc.verifiedBadge = 'gold';
    publicDoc.badgePerks = BADGE_TIER_CONFIG.gold.defaultPerks;
    publicDoc.badgeGrantedBy = params.uid;
  }

  if (params.avatarUrl && params.avatarUrl.trim()) {
    publicDoc.avatarUrl = params.avatarUrl.trim().slice(0, BLUEPRINT_LIMITS.AVATAR_URL_MAX);
  }

  const publicPath = `users/${params.uid}`;
  try {
    await setDoc(doc(db, 'users', params.uid), publicDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, publicPath);
  }

  const privatePath = `users/${params.uid}/private/settings`;
  const privateDoc: Record<string, unknown> = {
    uid: params.uid,
    email: isGuest ? '' : params.email.trim().slice(0, BLUEPRINT_LIMITS.EMAIL_MAX),
    accountStatus: 'active' as AccountStatus,
    relayOnlyMode: false,
    autoReconnect: true,
    chatTheme: 'slate' as ChatThemeId,
    updatedAt: serverTimestamp(),
  };
  if (!isGuest) {
    privateDoc.phoneDeadlineAtMs = nowMs + PHONE_VERIFICATION_GRACE_MS;
    if (phoneVerified && params.phoneNumber) {
      privateDoc.phoneNumber = params.phoneNumber.trim().slice(0, BLUEPRINT_LIMITS.PHONE_MAX);
      privateDoc.phoneVerifiedAtMs = nowMs;
    }
  }
  if (params.e2eeSyncedKey) {
    privateDoc.e2eeSyncedKey = params.e2eeSyncedKey;
    privateDoc.e2eeKeyHistory = dedupeSyncedPrivateKeys([params.e2eeSyncedKey]);
  }
  try {
    await setDoc(doc(db, 'users', params.uid, 'private', 'settings'), privateDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, privatePath);
  }
}

export async function updateUserProfileDocs(
  uid: string,
  profile: UserPublicProfile,
  privateSettings: UserPrivateAccount,
  patch: {
    displayName?: string;
    handle?: string;
    accountType?: AccountType;
    role?: string;
    company?: string;
    industry?: string;
    skills?: string[];
    website?: string;
    openToCollab?: boolean;
    location?: string;
    bio?: string;
    availability?: AvailabilityStatus;
    avatarUrl?: string;
    accentColor?: string;
    publicKeyJwk?: PublicKeyJwk;
    publicKeyHistory?: PublicKeyJwk[];
    e2eeSyncedKey?: SyncedPrivateKeyJwk;
    e2eeKeyHistory?: SyncedPrivateKeyJwk[];
    relayOnlyMode?: boolean;
    autoReconnect?: boolean;
    chatTheme?: ChatThemeId;
  }
): Promise<void> {
  if (!auth.currentUser && isLocalGuestModeActive()) {
    updateLocalGuestProfile(patch);
    return;
  }
  const cleanName = (patch.displayName ?? profile.displayName)
    .trim()
    .slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX);
  if (!cleanName) throw new Error('Display name is required');
  const cleanHandle = normalizeHandle(patch.handle ?? profile.handle, cleanName);
  const cleanAccent =
    patch.accentColor && BLUEPRINT_LIMITS.ACCENT_COLOR_PATTERN.test(patch.accentColor)
      ? patch.accentColor
      : profile.accentColor;

  const nextPublicKey = patch.publicKeyJwk ?? profile.publicKeyJwk;
  const mergedPublicHistory = dedupePublicKeys([
    nextPublicKey,
    ...(patch.publicKeyHistory || []),
    ...(profile.publicKeyHistory || []),
    profile.publicKeyJwk,
  ]);

  const updatePayload: Record<string, unknown> = {
    displayName: cleanName,
    handle: cleanHandle,
    accountType: patch.accountType ?? profile.accountType ?? 'personal',
    role: (patch.role ?? profile.role ?? '').trim().slice(0, BLUEPRINT_LIMITS.ROLE_MAX),
    company: (patch.company ?? profile.company ?? '').trim().slice(0, BLUEPRINT_LIMITS.COMPANY_MAX),
    industry: (patch.industry ?? profile.industry ?? '').trim().slice(0, BLUEPRINT_LIMITS.INDUSTRY_MAX),
    skills: sanitizeSkills(patch.skills ?? profile.skills),
    website: (patch.website ?? profile.website ?? '').trim().slice(0, BLUEPRINT_LIMITS.WEBSITE_MAX),
    openToCollab: patch.openToCollab ?? Boolean(profile.openToCollab),
    location: (patch.location ?? profile.location ?? '').trim().slice(0, BLUEPRINT_LIMITS.LOCATION_MAX),
    bio: (patch.bio ?? profile.bio ?? '').trim().slice(0, BLUEPRINT_LIMITS.BIO_MAX),
    availability: patch.availability ?? profile.availability,
    accentColor: cleanAccent,
    publicKeyJwk: nextPublicKey,
    publicKeyHistory: mergedPublicHistory,
    updatedAt: serverTimestamp(),
  };

  if (patch.avatarUrl === '') {
    updatePayload.avatarUrl = deleteField();
  } else {
    const nextAvatar = patch.avatarUrl !== undefined ? patch.avatarUrl : profile.avatarUrl;
    if (nextAvatar && nextAvatar.trim()) {
      updatePayload.avatarUrl = nextAvatar.trim().slice(0, BLUEPRINT_LIMITS.AVATAR_URL_MAX);
    }
  }

  const userPath = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }

  if (
    patch.relayOnlyMode !== undefined ||
    patch.autoReconnect !== undefined ||
    patch.chatTheme !== undefined ||
    patch.e2eeSyncedKey !== undefined ||
    patch.e2eeKeyHistory !== undefined
  ) {
    const privatePath = `users/${uid}/private/settings`;
    const nextSyncedKey = patch.e2eeSyncedKey ?? privateSettings.e2eeSyncedKey;
    const mergedKeyHistory = dedupeSyncedPrivateKeys([
      ...(nextSyncedKey ? [nextSyncedKey] : []),
      ...(patch.e2eeKeyHistory || []),
      ...(privateSettings.e2eeKeyHistory || []),
      ...(privateSettings.e2eeSyncedKey ? [privateSettings.e2eeSyncedKey] : []),
    ]);

    const privateUpdate: Record<string, unknown> = {
      email: privateSettings.email,
      relayOnlyMode: patch.relayOnlyMode ?? privateSettings.relayOnlyMode,
      autoReconnect: patch.autoReconnect ?? privateSettings.autoReconnect,
      chatTheme: patch.chatTheme ?? privateSettings.chatTheme ?? 'slate',
      updatedAt: serverTimestamp(),
    };
    if (nextSyncedKey) {
      privateUpdate.e2eeSyncedKey = nextSyncedKey;
    }
    if (mergedKeyHistory.length > 0) {
      privateUpdate.e2eeKeyHistory = mergedKeyHistory;
    }
    try {
      await updateDoc(doc(db, 'users', uid, 'private', 'settings'), privateUpdate);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, privatePath);
    }
  }
}

export async function grantUserVerifiedBadge(params: {
  targetUid: string;
  adminUid: string;
  tier: BadgeTier;
  customPerks?: string[];
}): Promise<void> {
  const userPath = `users/${params.targetUid}`;
  const cleanPerks =
    params.tier === 'none'
      ? []
      : (params.customPerks && params.customPerks.length > 0
          ? params.customPerks
          : BADGE_TIER_CONFIG[params.tier].defaultPerks
        )
          .map((p) => p.trim().slice(0, 64))
          .filter(Boolean)
          .slice(0, 10);

  try {
    await updateDoc(doc(db, 'users', params.targetUid), {
      verifiedBadge: params.tier,
      badgePerks: cleanPerks,
      badgeGrantedBy: params.adminUid.slice(0, 128),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}

export async function fetchServerPrivateSettings(
  uid: string
): Promise<UserPrivateAccount | null> {
  try {
    const snap = await getDocFromServer(doc(db, 'users', uid, 'private', 'settings'));
    return snap.exists() ? (snap.data() as UserPrivateAccount) : null;
  } catch {
    return null;
  }
}

export async function syncUserPrivateEncryptionKey(
  uid: string,
  privateSettings: UserPrivateAccount,
  e2eeSyncedKey: SyncedPrivateKeyJwk,
  e2eeKeyHistory?: SyncedPrivateKeyJwk[]
): Promise<void> {
  const privatePath = `users/${uid}/private/settings`;
  const mergedHistory = dedupeSyncedPrivateKeys([
    e2eeSyncedKey,
    ...(e2eeKeyHistory || []),
    ...(privateSettings.e2eeKeyHistory || []),
    ...(privateSettings.e2eeSyncedKey ? [privateSettings.e2eeSyncedKey] : []),
  ]);
  try {
    await updateDoc(doc(db, 'users', uid, 'private', 'settings'), {
      email: privateSettings.email,
      relayOnlyMode: privateSettings.relayOnlyMode,
      autoReconnect: privateSettings.autoReconnect,
      chatTheme: privateSettings.chatTheme ?? 'slate',
      e2eeSyncedKey,
      e2eeKeyHistory: mergedHistory,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, privatePath);
  }
}

export async function updateUserChatTheme(
  uid: string,
  privateSettings: UserPrivateAccount,
  chatTheme: ChatThemeId
): Promise<void> {
  if (!auth.currentUser && isLocalGuestModeActive()) {
    updateLocalGuestProfile({ chatTheme });
    return;
  }
  const privatePath = `users/${uid}/private/settings`;
  try {
    await updateDoc(doc(db, 'users', uid, 'private', 'settings'), {
      email: privateSettings.email,
      relayOnlyMode: privateSettings.relayOnlyMode,
      autoReconnect: privateSettings.autoReconnect,
      chatTheme,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, privatePath);
  }
}

const E2EE_ENVELOPE_PREFIX = '::airhub_v2::';

export function encodeEncryptedEnvelope(text: string, replyTo?: ReplyQuote): string {
  if (!replyTo) return text;
  const payload = {
    v: 2,
    text,
    replyTo: {
      id: replyTo.id.slice(0, 128),
      senderName: replyTo.senderName.slice(0, 60),
      snippet: replyTo.snippet.slice(0, 160),
    },
  };
  return `${E2EE_ENVELOPE_PREFIX}${JSON.stringify(payload)}`;
}

export function decodeEncryptedEnvelope(rawPlain: string): {
  text: string;
  replyTo?: ReplyQuote;
} {
  if (!rawPlain || !rawPlain.startsWith(E2EE_ENVELOPE_PREFIX)) {
    return { text: rawPlain };
  }
  try {
    const parsed = JSON.parse(rawPlain.slice(E2EE_ENVELOPE_PREFIX.length)) as {
      v?: number;
      text?: unknown;
      replyTo?: { id?: unknown; senderName?: unknown; snippet?: unknown };
    };
    const text = typeof parsed.text === 'string' ? parsed.text : '';
    const replyTo =
      parsed.replyTo &&
      typeof parsed.replyTo.id === 'string' &&
      typeof parsed.replyTo.senderName === 'string'
        ? {
            id: parsed.replyTo.id,
            senderName: parsed.replyTo.senderName,
            snippet: typeof parsed.replyTo.snippet === 'string' ? parsed.replyTo.snippet : '',
          }
        : undefined;
    return { text, replyTo };
  } catch {
    return { text: rawPlain };
  }
}

export async function lookupUserByUidOrHandle(
  rawQuery: string
): Promise<UserPublicProfile | null> {
  const trimmed = rawQuery.trim();
  if (!trimmed) return null;

  const cleanUid = trimmed.replace(/^@+/, '');
  if (!trimmed.startsWith('@') && BLUEPRINT_LIMITS.UID_PATTERN.test(cleanUid)) {
    try {
      const uidSnap = await getDoc(doc(db, 'users', cleanUid));
      if (uidSnap.exists()) {
        return uidSnap.data() as UserPublicProfile;
      }
    } catch {
      // continue to handle query
    }
  }

  const handleCandidate = trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
  const candidates = Array.from(
    new Set([handleCandidate, handleCandidate.toLowerCase()])
  ).filter((h) => BLUEPRINT_LIMITS.HANDLE_PATTERN.test(h));

  for (const h of candidates) {
    try {
      const snap = await getDocs(query(collection(db, 'users'), where('handle', '==', h), limit(2)));
      if (!snap.empty) {
        return snap.docs[0].data() as UserPublicProfile;
      }
    } catch {
      // fall through
    }
  }

  // Case-insensitive handle fallback within bounded limit(50)
  try {
    const batch = await getDocs(query(collection(db, 'users'), limit(50)));
    const targetLower = handleCandidate.toLowerCase();
    for (const d of batch.docs) {
      const u = d.data() as UserPublicProfile;
      if (u.handle?.toLowerCase() === targetLower || u.uid === cleanUid) {
        return u;
      }
    }
  } catch {
    // ignore
  }

  return null;
}

export async function fetchUsersByIds(uids: string[]): Promise<UserPublicProfile[]> {
  const unique = Array.from(new Set(uids.filter((id) => BLUEPRINT_LIMITS.UID_PATTERN.test(id))));
  if (unique.length === 0) return [];
  const results = await Promise.all(
    unique.map(async (uid) => {
      try {
        const snap = await getDoc(doc(db, 'users', uid));
        return snap.exists() ? (snap.data() as UserPublicProfile) : null;
      } catch {
        return null;
      }
    })
  );
  return results.filter((u): u is UserPublicProfile => Boolean(u));
}

export function getConversationAccessState(
  conv: ConversationDoc | undefined | null,
  myUid: string,
  myIsGuest: boolean,
  peer: UserPublicProfile | undefined | null
): {
  isUnverified: boolean;
  isPendingIncoming: boolean;
  isPendingOutgoing: boolean;
  isDeclined: boolean;
  canSendMessages: boolean;
  canCall: boolean;
  needsRequestFirst: boolean;
  peerHasBadge: boolean;
} {
  const peerHasBadge = Boolean(peer?.verifiedBadge && peer.verifiedBadge !== 'none');
  const status = conv?.requestStatus;
  const messageCount = typeof conv?.messageCount === 'number' ? conv.messageCount : 0;

  if (!conv) {
    return {
      isUnverified: true,
      isPendingIncoming: false,
      isPendingOutgoing: false,
      isDeclined: false,
      canSendMessages: false,
      canCall: false,
      needsRequestFirst: true,
      peerHasBadge,
    };
  }

  // Legacy conversations (created prior to requestStatus) remain accepted/verified
  if (conv && status === undefined) {
    return {
      isUnverified: false,
      isPendingIncoming: false,
      isPendingOutgoing: false,
      isDeclined: false,
      canSendMessages: true,
      canCall: true,
      needsRequestFirst: false,
      peerHasBadge,
    };
  }

  if (conv && (status === 'accepted' || messageCount >= 2)) {
    return {
      isUnverified: false,
      isPendingIncoming: false,
      isPendingOutgoing: false,
      isDeclined: false,
      canSendMessages: true,
      canCall: true,
      needsRequestFirst: false,
      peerHasBadge,
    };
  }

  if (status === 'declined') {
    return {
      isUnverified: true,
      isPendingIncoming: false,
      isPendingOutgoing: conv?.requesterId === myUid,
      isDeclined: true,
      canSendMessages: false,
      canCall: false,
      needsRequestFirst: true,
      peerHasBadge,
    };
  }

  const isPendingIncoming = Boolean(conv && status === 'pending' && conv.recipientId === myUid);
  const isPendingOutgoing = Boolean(conv && status === 'pending' && conv.requesterId === myUid);

  // Guests cannot message or call anyone until the recipient explicitly accepts their request.
  // Nobody can message or call a Verified/Premium-badged user until the badged user accepts or >= 2 messages were talked.
  const recipientAccepted = status === 'accepted';
  const isRecipientSelf = Boolean(conv && conv.recipientId === myUid);

  let canSendMessages = true;
  if (myIsGuest && !recipientAccepted) {
    canSendMessages = false;
  } else if (peerHasBadge && !recipientAccepted && !isRecipientSelf && messageCount < 2) {
    canSendMessages = false;
  }

  const canCall = Boolean(conv && (recipientAccepted || messageCount >= 2));

  return {
    isUnverified: true,
    isPendingIncoming,
    isPendingOutgoing,
    isDeclined: false,
    canSendMessages,
    canCall,
    needsRequestFirst: !canSendMessages,
    peerHasBadge,
  };
}

export async function sendConversationRequest(
  myProfile: UserPublicProfile,
  peer: UserPublicProfile
): Promise<ConversationDoc> {
  const convId = makeConversationId(myProfile.uid, peer.uid);
  const [participantA, participantB] = [myProfile.uid, peer.uid].sort();
  const convRef = doc(db, 'conversations', convId);
  const convPath = `conversations/${convId}`;
  const preview = `${myProfile.displayName.split(' ')[0]} sent a message request`.slice(
    0,
    BLUEPRINT_LIMITS.LAST_PREVIEW_MAX
  );

  try {
    let resultDoc: ConversationDoc | null = null;
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(convRef);
      if (!snap.exists()) {
        const docData: Record<string, unknown> = {
          id: convId,
          participantA,
          participantB,
          participants: [participantA, participantB],
          lastMessagePreview: preview,
          requestStatus: 'pending' as ConversationRequestStatus,
          requesterId: myProfile.uid,
          recipientId: peer.uid,
          messageCount: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        tx.set(convRef, docData);
        resultDoc = {
          ...(docData as unknown as ConversationDoc),
          createdAt: null,
          updatedAt: null,
        };
      } else {
        const existing = snap.data() as ConversationDoc;
        if (existing.requestStatus === 'declined' && existing.requesterId === myProfile.uid) {
          tx.update(convRef, {
            requestStatus: 'pending' as ConversationRequestStatus,
            lastMessagePreview: preview,
            updatedAt: serverTimestamp(),
          });
        }
        resultDoc = existing;
      }
    });

    void dispatchBackgroundPush({
      kind: 'message',
      eventType: 'msg:new',
      eventId: `req_${convId}_${Date.now()}`,
      conversationId: convId,
      recipientUids: [peer.uid],
      senderDisplayName: `${myProfile.displayName} (Message Request)`,
    });

    return (
      resultDoc || {
        id: convId,
        participantA,
        participantB,
        participants: [participantA, participantB],
        lastMessagePreview: preview,
        requestStatus: 'pending',
        requesterId: myProfile.uid,
        recipientId: peer.uid,
        messageCount: 0,
      }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, convPath);
  }
}

export async function respondToConversationRequest(
  myUid: string,
  peerUid: string,
  decision: 'accepted' | 'declined'
): Promise<void> {
  if (!auth.currentUser && isLocalGuestModeActive()) {
    return;
  }
  const convId = makeConversationId(myUid, peerUid);
  const convPath = `conversations/${convId}`;
  const updateData: Record<string, unknown> = {
    requestStatus: decision,
    lastMessagePreview: decision === 'accepted' ? 'Request accepted · Start chatting' : 'Message request declined',
    updatedAt: serverTimestamp(),
  };
  if (decision === 'accepted') {
    updateData.acceptedAtMs = Date.now();
  }
  try {
    await updateDoc(doc(db, 'conversations', convId), updateData);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, convPath);
  }
}

export async function requestPhoneVerification(
  uid: string,
  phoneNumber: string
): Promise<void> {
  const cleanPhone = phoneNumber.trim().slice(0, BLUEPRINT_LIMITS.PHONE_MAX);
  if (!BLUEPRINT_LIMITS.PHONE_PATTERN.test(cleanPhone)) {
    throw new Error('Please enter a valid international E.164 mobile number.');
  }
  try {
    await updateDoc(doc(db, 'users', uid, 'private', 'settings'), {
      phoneNumber: cleanPhone,
      phoneVerificationRequested: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/private/settings`);
  }

  try {
    await updateDoc(doc(db, 'users', uid), {
      phoneVerificationRequested: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function adminApprovePhoneVerification(
  targetUid: string,
  phoneNumber: string
): Promise<void> {
  const cleanPhone = phoneNumber.trim().slice(0, BLUEPRINT_LIMITS.PHONE_MAX);
  if (!BLUEPRINT_LIMITS.PHONE_PATTERN.test(cleanPhone)) {
    throw new Error('Please enter a valid international E.164 mobile number.');
  }
  const nowMs = Date.now();
  try {
    await updateDoc(doc(db, 'users', targetUid, 'private', 'settings'), {
      phoneNumber: cleanPhone,
      phoneVerifiedAtMs: nowMs,
      phoneVerificationRequested: false,
      accountStatus: 'active' as AccountStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}/private/settings`);
  }

  try {
    await updateDoc(doc(db, 'users', targetUid), {
      phoneVerified: true,
      phoneVerificationRequested: false,
      accountStatus: 'active' as AccountStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function backfillPhoneDeadlineIfMissing(
  uid: string,
  deadlineAtMs: number
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid, 'private', 'settings'), {
      phoneDeadlineAtMs: deadlineAtMs,
      accountStatus: 'active' as AccountStatus,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // non-fatal
  }
}

export async function markAccountSuspendedAndNotifyEmail(
  uid: string,
  displayName: string,
  privateSettings: UserPrivateAccount | null
): Promise<boolean> {
  const nowMs = Date.now();
  try {
    await updateDoc(doc(db, 'users', uid, 'private', 'settings'), {
      accountStatus: 'suspended' as AccountStatus,
      suspendedAtMs: privateSettings?.suspendedAtMs || nowMs,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // ignore concurrent updates
  }

  try {
    await updateDoc(doc(db, 'users', uid), {
      accountStatus: 'suspended' as AccountStatus,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // ignore
  }

  if (privateSettings?.suspensionEmailSentAtMs) {
    return false;
  }

  try {
    const idToken = await auth.currentUser?.getIdToken().catch(() => null);
    if (!idToken) return false;
    const resp = await fetch(getRelayHttpUrl('/api/account-suspension-email'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ displayName }),
    });
    if (resp.ok) {
      await updateDoc(doc(db, 'users', uid, 'private', 'settings'), {
        suspensionEmailSentAtMs: Date.now(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      const data = (await resp.json().catch(() => ({}))) as { sent?: boolean };
      return Boolean(data.sent);
    }
  } catch {
    // non-fatal
  }
  return false;
}

export async function grantPhoneShare(
  ownerUid: string,
  viewerUid: string,
  phoneNumber: string
): Promise<void> {
  const grantPath = `users/${ownerUid}/sharedPhones/${viewerUid}`;
  const cleanPhone = phoneNumber.trim().slice(0, BLUEPRINT_LIMITS.PHONE_MAX);
  const payload: PhoneShareGrant = {
    id: viewerUid,
    ownerId: ownerUid,
    viewerUid,
    phoneNumber: cleanPhone,
    grantedAtMs: Date.now(),
    updatedAt: null,
  };
  try {
    await setDoc(doc(db, 'users', ownerUid, 'sharedPhones', viewerUid), {
      ...payload,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, grantPath);
  }
}

export async function revokePhoneShare(ownerUid: string, viewerUid: string): Promise<void> {
  const grantPath = `users/${ownerUid}/sharedPhones/${viewerUid}`;
  try {
    await deleteDoc(doc(db, 'users', ownerUid, 'sharedPhones', viewerUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, grantPath);
  }
}

export async function upgradeGuestProfileToStandard(
  uid: string,
  email: string
): Promise<void> {
  const nowMs = Date.now();
  try {
    await updateDoc(doc(db, 'users', uid), {
      isGuest: false,
      guestExpiresAtMs: deleteField(),
      accountStatus: 'active' as AccountStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
  try {
    await updateDoc(doc(db, 'users', uid, 'private', 'settings'), {
      email: email.trim().slice(0, BLUEPRINT_LIMITS.EMAIL_MAX),
      phoneDeadlineAtMs: nowMs + PHONE_VERIFICATION_GRACE_MS,
      accountStatus: 'active' as AccountStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/private/settings`);
  }
}

async function ensureConversationDoc(
  myUid: string,
  peerUid: string,
  preview: string,
  incrementMessageCount = false
): Promise<string> {
  const convId = makeConversationId(myUid, peerUid);
  const [participantA, participantB] = [myUid, peerUid].sort();
  const convRef = doc(db, 'conversations', convId);
  const convPath = `conversations/${convId}`;
  const cleanPreview = preview.slice(0, BLUEPRINT_LIMITS.LAST_PREVIEW_MAX);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(convRef);
      if (!snap.exists()) {
        tx.set(convRef, {
          id: convId,
          participantA,
          participantB,
          participants: [participantA, participantB],
          lastMessagePreview: cleanPreview,
          requestStatus: 'pending' as ConversationRequestStatus,
          requesterId: myUid,
          recipientId: peerUid,
          messageCount: incrementMessageCount ? 1 : 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const existing = snap.data() as ConversationDoc;
        const currentCount = typeof existing.messageCount === 'number' ? existing.messageCount : 0;
        const nextCount = incrementMessageCount ? currentCount + 1 : currentCount;
        const updateData: Record<string, unknown> = {
          lastMessagePreview: cleanPreview,
          updatedAt: serverTimestamp(),
        };
        if (incrementMessageCount) {
          updateData.messageCount = nextCount;
          if (
            existing.requestStatus === 'pending' &&
            (existing.recipientId === myUid || nextCount >= 2)
          ) {
            updateData.requestStatus = 'accepted' as ConversationRequestStatus;
            updateData.acceptedAtMs = Date.now();
          }
        }
        tx.update(convRef, updateData);
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, convPath);
  }

  return convId;
}

export async function sendTypingStateFirestore(
  myUid: string,
  peerUid: string,
  isActive: boolean,
  activity: 'typing' | 'recording' = 'typing'
): Promise<void> {
  if (!auth.currentUser && isLocalGuestModeActive()) return;
  const convId = makeConversationId(myUid, peerUid);
  const [participantA, participantB] = [myUid, peerUid].sort();
  const fieldName =
    activity === 'recording'
      ? participantA === myUid
        ? 'recordingAUntil'
        : 'recordingBUntil'
      : participantA === myUid
      ? 'typingAUntil'
      : 'typingBUntil';
  const untilMs = isActive ? Date.now() + (activity === 'recording' ? 9000 : 5500) : 0;
  const convRef = doc(db, 'conversations', convId);

  try {
    const snap = await getDoc(convRef);
    if (!snap.exists()) {
      return;
    }
    await updateDoc(convRef, {
      [fieldName]: untilMs,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal fallback alongside WebSocket typing:state
  }
}

export async function sendEncryptedTextMessage(params: {
  myUid: string;
  myDisplayName?: string;
  myPublicKeyX?: string;
  peer: UserPublicProfile;
  myPrivateKey: CryptoKey;
  text: string;
  replyTo?: ReplyQuote;
  forwardedFrom?: string;
}): Promise<void> {
  const trimmed = params.text.trim();
  if (!trimmed) return;
  if (trimmed.length > 8000) {
    throw new Error('Message exceeds maximum allowed length');
  }
  if (!auth.currentUser && isLocalGuestModeActive()) {
    guestSendDirectMessage({
      myUid: params.myUid,
      peerUid: params.peer.uid,
      text: trimmed,
      replyTo: params.replyTo,
      forwardedFrom: params.forwardedFrom,
    });
    return;
  }

  const convId = await ensureConversationDoc(
    params.myUid,
    params.peer.uid,
    'Encrypted message',
    true
  );
  const myTag = params.myPublicKeyX || 'active';
  const aesKey = await deriveConversationAesKey(
    params.myPrivateKey,
    params.peer.publicKeyJwk,
    `${convId}:${myTag}:${params.peer.publicKeyJwk.x}`
  );
  const { ciphertext, iv } = await encryptText(
    aesKey,
    encodeEncryptedEnvelope(trimmed, params.replyTo)
  );

  if (ciphertext.length > BLUEPRINT_LIMITS.CIPHERTEXT_MAX) {
    throw new Error('Encrypted payload too large');
  }

  const msgId = `msg_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const msgPath = `conversations/${convId}/messages/${msgId}`;
  const msgDoc: Record<string, unknown> = {
    id: msgId,
    conversationId: convId,
    senderId: params.myUid,
    recipientId: params.peer.uid,
    ciphertext,
    iv,
    e2eeVersion: 1,
    recipientKeyX: params.peer.publicKeyJwk.x.slice(0, 128),
    createdAt: serverTimestamp(),
  };
  if (params.myPublicKeyX) {
    msgDoc.senderKeyX = params.myPublicKeyX.slice(0, 128);
  }
  if (params.forwardedFrom && params.forwardedFrom.trim()) {
    msgDoc.forwardedFrom = params.forwardedFrom.trim().slice(0, 80);
  }
  try {
    await setDoc(doc(db, 'conversations', convId, 'messages', msgId), msgDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, msgPath);
  }

  // Never include plaintext E2EE message content in push payloads
  void dispatchBackgroundPush({
    kind: 'message',
    eventType: 'msg:new',
    eventId: msgId,
    conversationId: convId,
    recipientUids: [params.peer.uid],
    senderDisplayName: params.myDisplayName || 'AirHub Contact',
  });
}

export async function editConversationMessage(params: {
  myUid: string;
  myPublicKeyX?: string;
  peer: UserPublicProfile;
  myPrivateKey: CryptoKey;
  messageId: string;
  nextText: string;
  replyTo?: ReplyQuote;
}): Promise<void> {
  const trimmed = params.nextText.trim();
  if (!trimmed) throw new Error('Edited message cannot be empty');
  if (trimmed.length > 8000) throw new Error('Message exceeds maximum allowed length');
  if (!auth.currentUser && isLocalGuestModeActive()) {
    guestEditDirectMessage(params.messageId, trimmed);
    return;
  }

  const convId = makeConversationId(params.myUid, params.peer.uid);
  const myTag = params.myPublicKeyX || 'active';
  const aesKey = await deriveConversationAesKey(
    params.myPrivateKey,
    params.peer.publicKeyJwk,
    `${convId}:${myTag}:${params.peer.publicKeyJwk.x}`
  );
  const { ciphertext, iv } = await encryptText(
    aesKey,
    encodeEncryptedEnvelope(trimmed, params.replyTo)
  );
  const msgPath = `conversations/${convId}/messages/${params.messageId}`;
  try {
    await updateDoc(doc(db, 'conversations', convId, 'messages', params.messageId), {
      ciphertext,
      iv,
      editedAtMs: Date.now(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, msgPath);
  }
}

export async function toggleConversationPin(params: {
  myUid: string;
  peerUid: string;
  messageId: string | null;
  preview?: string;
}): Promise<void> {
  const convId = makeConversationId(params.myUid, params.peerUid);
  if (!auth.currentUser && isLocalGuestModeActive()) {
    guestToggleConversationPin(convId, params.messageId, params.preview, params.myUid);
    return;
  }
  const convPath = `conversations/${convId}`;
  try {
    await updateDoc(doc(db, 'conversations', convId), {
      pinnedMessageId: params.messageId ? params.messageId.slice(0, 128) : deleteField(),
      pinnedPreview:
        params.messageId && params.preview
          ? params.preview.trim().slice(0, 140)
          : deleteField(),
      pinnedByUid: params.messageId ? params.myUid.slice(0, 128) : deleteField(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, convPath);
  }
}

export interface SendEncryptedAttachmentParams {
  file: File;
  myUid: string;
  myPublicKeyX?: string;
  peer: UserPublicProfile;
  myPrivateKey: CryptoKey;
  caption?: string;
  replyTo?: ReplyQuote;
  signal?: AbortSignal;
  onOptimisticStart: (pendingMsg: DecryptedMessage) => void;
  onLocalProgress?: (
    messageId: string,
    progress: number,
    bytesTransferred: number,
    speedBps: number
  ) => void;
  onLocalError?: (messageId: string, errorMessage: string) => void;
}

const decryptedAttachmentCache = new Map<string, string>();

export function clearDecryptedAttachmentCache(): void {
  decryptedAttachmentCache.forEach((url) => {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  });
  decryptedAttachmentCache.clear();
}

export async function sendEncryptedAttachmentWithProgress({
  file,
  myUid,
  myPublicKeyX,
  peer,
  myPrivateKey,
  caption = '',
  replyTo,
  signal,
  onOptimisticStart,
  onLocalProgress,
  onLocalError,
}: SendEncryptedAttachmentParams): Promise<void> {
  if (file.size > BLUEPRINT_LIMITS.ATTACHMENT_MAX_BYTES) {
    throw new Error('Attachment must be 100 MB or smaller');
  }

  const attachmentId = `att_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const messageId = `msg_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const conversationId = makeConversationId(myUid, peer.uid);
  const cleanName = file.name.slice(0, BLUEPRINT_LIMITS.ATTACHMENT_NAME_MAX) || 'attachment';
  const cleanMime = (file.type || 'application/octet-stream').slice(0, BLUEPRINT_LIMITS.ATTACHMENT_MIME_MAX);
  const totalBytes = Math.max(1, file.size);
  const startedAt = Date.now();

  const optimisticMessage: DecryptedMessage = {
    id: messageId,
    conversationId,
    senderId: myUid,
    recipientId: peer.uid,
    text: caption.trim(),
    replyTo,
    encrypted: true,
    createdAtMs: startedAt,
    attachment: {
      id: attachmentId,
      fileName: cleanName,
      mimeType: cleanMime,
      totalBytes,
      bytesTransferred: 0,
      progress: 1,
      status: 'uploading',
      speedBps: 0,
    },
  };
  onOptimisticStart(optimisticMessage);

  if (!auth.currentUser && isLocalGuestModeActive()) {
    const fakeSteps = [22, 54, 82, 100];
    for (const pct of fakeSteps) {
      if (signal?.aborted) {
        onLocalError?.(messageId, 'Transfer cancelled');
        throw new Error('Transfer cancelled');
      }
      await new Promise((r) => window.setTimeout(r, 90));
      const shown = Math.round((pct / 100) * totalBytes);
      onLocalProgress?.(messageId, pct, shown, Math.max(1024 * 1024, Math.round(totalBytes / 0.4)));
    }
    const localUrl = URL.createObjectURL(file);
    const localIv = `guest_${attachmentId}`;
    decryptedAttachmentCache.set(`${conversationId}:${messageId}:${localIv}`, localUrl);
    guestUpsertDirectAttachmentMessage({
      ...optimisticMessage,
      attachment: {
        ...optimisticMessage.attachment!,
        bytesTransferred: totalBytes,
        progress: 100,
        status: 'complete',
        fileUrl: localUrl,
        attachmentIv: localIv,
      },
    });
    return;
  }

  realtimeClient.send('attachment:started', {
    attachmentId,
    messageId,
    conversationId,
    senderId: myUid,
    recipientId: peer.uid,
    fileName: cleanName,
    mimeType: cleanMime,
    totalBytes,
    bytesTransferred: 0,
    progress: 1,
    speedBps: 0,
    createdAtMs: startedAt,
  });

  const initPromise = hasExternalRelay()
    ? fetch(getRelayHttpUrl('/api/attachments/init'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          attachmentId,
          messageId,
          conversationId,
          senderId: myUid,
          recipientId: peer.uid,
          fileName: cleanName,
          mimeType: cleanMime,
          totalBytes,
        }),
      })
        .then((r) => r.ok && (r.headers.get('content-type') || '').includes('application/json'))
        .catch(() => false)
    : Promise.resolve(false);

  let msgDocCreated = false;
  let httpSessionReady = false;

  try {
    const myTag = myPublicKeyX || 'active';
    const aesKey = await deriveConversationAesKey(
      myPrivateKey,
      peer.publicKeyJwk,
      `${conversationId}:${myTag}:${peer.publicKeyJwk.x}`
    );
    const { ciphertext, iv } = await encryptText(
      aesKey,
      encodeEncryptedEnvelope(caption.trim(), replyTo)
    );

    await ensureConversationDoc(myUid, peer.uid, 'Encrypted attachment', true);
    const msgPath = `conversations/${conversationId}/messages/${messageId}`;
    const msgPayload: Record<string, unknown> = {
      id: messageId,
      conversationId,
      senderId: myUid,
      recipientId: peer.uid,
      ciphertext,
      iv,
      e2eeVersion: 1,
      recipientKeyX: peer.publicKeyJwk.x.slice(0, 128),
      attachmentId,
      attachmentName: cleanName,
      attachmentMime: cleanMime,
      attachmentSize: totalBytes,
      attachmentStatus: 'uploading',
      createdAt: serverTimestamp(),
    };
    if (myPublicKeyX) {
      msgPayload.senderKeyX = myPublicKeyX.slice(0, 128);
    }
    try {
      await setDoc(doc(db, 'conversations', conversationId, 'messages', messageId), msgPayload);
      msgDocCreated = true;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, msgPath);
    }

    httpSessionReady = await initPromise;

    const rawBuffer = await file.arrayBuffer();
    const { encryptedBuffer, iv: attachmentIv } = await encryptBytes(aesKey, rawBuffer);
    const encBytes = new Uint8Array(encryptedBuffer);
    const encTotal = encBytes.byteLength;

    const persistToFirestoreChunks = encTotal <= BLUEPRINT_LIMITS.ATTACHMENT_MAX_BYTES + 16384;
    const chunkSize = persistToFirestoreChunks
      ? Math.min(500 * 1024, Math.max(4096, Math.ceil(encTotal / 4)))
      : encTotal > 512 * 1024
      ? 256 * 1024
      : Math.max(4096, Math.ceil(encTotal / 6));
    const totalChunks = Math.max(1, Math.ceil(encTotal / chunkSize));

    let httpUploadOk = httpSessionReady;
    const uploadStart = Date.now();
    let completedChunks = 0;
    const concurrency = httpUploadOk ? 1 : 4;

    const uploadSingleChunk = async (idx: number) => {
      if (signal?.aborted) {
        throw new Error('Transfer cancelled');
      }
      const start = idx * chunkSize;
      const end = Math.min(encTotal, start + chunkSize);
      const slice = encBytes.slice(start, end);
      const tasks: Promise<void>[] = [];

      if (httpUploadOk) {
        tasks.push(
          fetch(getRelayHttpUrl(`/api/attachments/${encodeURIComponent(attachmentId)}/chunk-bin`), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/octet-stream',
              'x-chunk-index': String(idx),
            },
            signal,
            body: slice,
          })
            .then((r) => {
              if (!r.ok) httpUploadOk = false;
            })
            .catch(() => {
              httpUploadOk = false;
            })
        );
      }

      if (persistToFirestoreChunks) {
        const chunkId = `chk_${String(idx).padStart(4, '0')}`;
        const chunkPath = `conversations/${conversationId}/messages/${messageId}/chunks/${chunkId}`;
        tasks.push(
          setDoc(doc(db, 'conversations', conversationId, 'messages', messageId, 'chunks', chunkId), {
            id: chunkId,
            messageId,
            index: idx,
            dataBase64: bytesToBase64(slice),
            createdAt: serverTimestamp(),
          }).catch((error) => {
            handleFirestoreError(error, OperationType.CREATE, chunkPath);
          })
        );
      }

      await Promise.all(tasks);

      if (!httpUploadOk && !persistToFirestoreChunks) {
        throw new Error('Attachment exceeds the 100 MB encrypted size limit.');
      }

      completedChunks += 1;
      const elapsedSec = Math.max(0.05, (Date.now() - uploadStart) / 1000);
      const ratio = Math.min(1, completedChunks / totalChunks);
      const shownBytes = Math.round(ratio * totalBytes);
      const speedBps = Math.round(shownBytes / elapsedSec);
      const pct = Math.min(99, Math.max(2, Math.round(ratio * 100)));

      onLocalProgress?.(messageId, pct, shownBytes, speedBps);
      realtimeClient.send('attachment:progress', {
        attachmentId,
        messageId,
        conversationId,
        recipientId: peer.uid,
        bytesTransferred: shownBytes,
        totalBytes,
        progress: pct,
        speedBps,
      });
    };

    for (let baseIdx = 0; baseIdx < totalChunks; baseIdx += concurrency) {
      const batch: Promise<void>[] = [];
      for (let offset = 0; offset < concurrency && baseIdx + offset < totalChunks; offset++) {
        batch.push(uploadSingleChunk(baseIdx + offset));
      }
      await Promise.all(batch);
    }

    let completedFileUrl = 'firestore://chunks';
    if (httpUploadOk) {
      try {
        const completeRes = await fetch(getRelayHttpUrl(`/api/attachments/${encodeURIComponent(attachmentId)}/complete`), {
          method: 'POST',
          signal,
        });
        if (completeRes.ok && (completeRes.headers.get('content-type') || '').includes('application/json')) {
          const completed = (await completeRes.json()) as { fileUrl?: string };
          if (completed.fileUrl) {
            completedFileUrl = completed.fileUrl.slice(0, BLUEPRINT_LIMITS.ATTACHMENT_URL_MAX);
          }
        }
      } catch {
        // Firestore chunks fallback handles retrieval
      }
    }

    const localObjectUrl = URL.createObjectURL(file);
    decryptedAttachmentCache.set(
      `${conversationId}:${messageId}:${attachmentIv}`,
      localObjectUrl
    );

    const msgPathUpdate = `conversations/${conversationId}/messages/${messageId}`;
    try {
      await updateDoc(doc(db, 'conversations', conversationId, 'messages', messageId), {
        attachmentStatus: 'complete',
        attachmentUrl: completedFileUrl,
        attachmentIv,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, msgPathUpdate);
    }

    realtimeClient.send('attachment:complete', {
      attachmentId,
      messageId,
      conversationId,
      recipientId: peer.uid,
      fileUrl: completedFileUrl,
      attachmentIv,
      totalBytes,
    });
  } catch (err) {
    const wasCancelled =
      Boolean(signal?.aborted) ||
      (err instanceof Error && err.message === 'Transfer cancelled');
    const message = wasCancelled
      ? 'Transfer cancelled'
      : formatAppError(err, 'Attachment upload failed');
    onLocalError?.(messageId, message);

    realtimeClient.send('attachment:error', {
      attachmentId,
      messageId,
      conversationId,
      recipientId: peer.uid,
      errorMessage: message,
    });

    if (httpSessionReady) {
      await fetch(getRelayHttpUrl(`/api/attachments/${encodeURIComponent(attachmentId)}/fail`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ errorMessage: message }),
      }).catch(() => {});
    }

    if (msgDocCreated) {
      if (wasCancelled) {
        await deleteConversationMessage(conversationId, messageId).catch(() => {});
      } else {
        try {
          await updateDoc(doc(db, 'conversations', conversationId, 'messages', messageId), {
            attachmentStatus: 'error',
          });
        } catch {
          // Ignore cleanup update errors
        }
      }
    }

    throw new Error(message);
  }
}

export async function getDecryptedAttachmentUrl(params: {
  conversationId: string;
  messageId: string;
  fileUrl: string;
  aesKey: CryptoKey;
  attachmentIv: string;
  mimeType: string;
  keyTag?: string;
  collectionRoot?: 'conversations' | 'groups';
}): Promise<string> {
  const {
    conversationId,
    messageId,
    fileUrl,
    aesKey,
    attachmentIv,
    mimeType,
    keyTag = 'k',
    collectionRoot = 'conversations',
  } = params;
  const senderDirectKey = `${conversationId}:${messageId}:${attachmentIv}`;
  const cachedDirect = decryptedAttachmentCache.get(senderDirectKey);
  if (cachedDirect) return cachedDirect;

  const cacheKey = `${senderDirectKey}:${keyTag}`;
  const cached = decryptedAttachmentCache.get(cacheKey);
  if (cached) return cached;

  let encryptedBuf: ArrayBuffer | null = null;

  const resolvedUrl = resolveMediaUrl(fileUrl);
  if (resolvedUrl && (resolvedUrl.startsWith('/') || resolvedUrl.startsWith('http'))) {
    try {
      const res = await fetch(resolvedUrl);
      const ct = res.headers.get('content-type') || '';
      if (res.ok && !ct.includes('text/html')) {
        encryptedBuf = await res.arrayBuffer();
      }
    } catch {
      // Fall through to Firestore encrypted chunks
    }
  }

  if (!encryptedBuf && (attachmentIv.startsWith('guest_') || (!auth.currentUser && isLocalGuestModeActive()))) {
    throw new Error('FETCH_MISSING');
  }

  if (!encryptedBuf) {
    const chunksSnap = await getDocs(
      collection(db, collectionRoot, conversationId, 'messages', messageId, 'chunks')
    );
    if (!chunksSnap.empty) {
      const sorted = chunksSnap.docs
        .map((d) => d.data() as { index: number; dataBase64: string })
        .sort((a, b) => a.index - b.index);
      const parts = sorted.map((c) => base64ToBytes(c.dataBase64));
      const totalLen = parts.reduce((acc, p) => acc + p.byteLength, 0);
      const merged = new Uint8Array(totalLen);
      let offset = 0;
      for (const p of parts) {
        merged.set(p, offset);
        offset += p.byteLength;
      }
      encryptedBuf = merged.buffer;
    }
  }

  if (!encryptedBuf || encryptedBuf.byteLength === 0) {
    throw new Error('FETCH_MISSING');
  }

  let plainBuf: ArrayBuffer;
  try {
    plainBuf = await decryptBytes(aesKey, encryptedBuf, attachmentIv);
  } catch {
    throw new Error('DECRYPT_MISMATCH');
  }

  const blob = new Blob([plainBuf], { type: mimeType || 'application/octet-stream' });
  const objectUrl = URL.createObjectURL(blob);
  decryptedAttachmentCache.set(cacheKey, objectUrl);
  return objectUrl;
}

// === Groups & Communities ===

export async function createGroupOrCommunity(params: {
  ownerId: string;
  name: string;
  kind: GroupKind;
  description?: string;
  category?: string;
  photoUrl?: string;
  accentColor: string;
  memberIds: string[];
  isPublic?: boolean;
}): Promise<GroupDoc> {
  const cleanName = params.name.trim().slice(0, BLUEPRINT_LIMITS.GROUP_NAME_MAX);
  if (!cleanName) throw new Error('Name is required');
  if (!auth.currentUser && isLocalGuestModeActive()) {
    return guestCreateGroup(params);
  }

  const groupId = `${params.kind === 'community' ? 'comm' : 'grp'}_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const uniqueMembers = Array.from(new Set([params.ownerId, ...params.memberIds.filter(Boolean)])).slice(0, 250);
  const cleanAccent = BLUEPRINT_LIMITS.ACCENT_COLOR_PATTERN.test(params.accentColor)
    ? params.accentColor
    : '#10B981';
  const groupKey = generateGroupSymmetricKeyBase64();
  const isPublic = params.kind === 'community' ? (params.isPublic ?? true) : false;

  const payload: Record<string, unknown> = {
    id: groupId,
    name: cleanName,
    kind: params.kind,
    description: (params.description || '').trim().slice(0, BLUEPRINT_LIMITS.GROUP_DESC_MAX),
    category: (params.category || (params.kind === 'community' ? 'Community' : 'Team')).trim().slice(0, BLUEPRINT_LIMITS.GROUP_CATEGORY_MAX),
    accentColor: cleanAccent,
    ownerId: params.ownerId,
    adminIds: [params.ownerId],
    memberIds: uniqueMembers,
    isPublic,
    lastMessagePreview: params.kind === 'community' ? 'Community launched' : 'Group created',
    groupKey,
    permissions: DEFAULT_GROUP_PERMISSIONS,
    slowModeSec: 0,
    restrictedMemberIds: [],
    bannedIds: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.photoUrl && params.photoUrl.trim()) {
    payload.photoUrl = params.photoUrl.trim().slice(0, BLUEPRINT_LIMITS.AVATAR_URL_MAX);
  }

  const path = `groups/${groupId}`;
  try {
    await setDoc(doc(db, 'groups', groupId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return {
    ...(payload as unknown as GroupDoc),
    createdAt: null,
    updatedAt: null,
  };
}

export async function updateGroupProfileDoc(
  group: GroupDoc,
  patch: {
    name?: string;
    description?: string;
    category?: string;
    photoUrl?: string;
    accentColor?: string;
    memberIds?: string[];
    adminIds?: string[];
    isPublic?: boolean;
    permissions?: GroupPermissions;
    slowModeSec?: number;
    restrictedMemberIds?: string[];
    bannedIds?: string[];
  }
): Promise<void> {
  const cleanName = (patch.name ?? group.name).trim().slice(0, BLUEPRINT_LIMITS.GROUP_NAME_MAX);
  if (!cleanName) throw new Error('Group name is required');
  const nextBanned = Array.from(
    new Set((patch.bannedIds ?? group.bannedIds ?? []).filter((id) => id && id !== group.ownerId))
  ).slice(0, 250);
  const bannedSet = new Set(nextBanned);
  const nextMembers = Array.from(
    new Set([group.ownerId, ...(patch.memberIds ?? group.memberIds).filter((id) => !bannedSet.has(id))])
  ).slice(0, 250);
  const memberSet = new Set(nextMembers);
  const nextAdmins = Array.from(
    new Set([group.ownerId, ...(patch.adminIds ?? group.adminIds).filter((id) => memberSet.has(id))])
  ).slice(0, 20);
  const nextRestricted = Array.from(
    new Set((patch.restrictedMemberIds ?? group.restrictedMemberIds ?? []).filter((id) => id !== group.ownerId && memberSet.has(id)))
  ).slice(0, 250);
  const nextSlowMode = Math.max(
    0,
    Math.min(3600, Math.round(patch.slowModeSec ?? group.slowModeSec ?? 0))
  );

  const payload: Record<string, unknown> = {
    name: cleanName,
    description: (patch.description ?? group.description ?? '').trim().slice(0, BLUEPRINT_LIMITS.GROUP_DESC_MAX),
    category: (patch.category ?? group.category ?? '').trim().slice(0, BLUEPRINT_LIMITS.GROUP_CATEGORY_MAX),
    accentColor:
      patch.accentColor && BLUEPRINT_LIMITS.ACCENT_COLOR_PATTERN.test(patch.accentColor)
        ? patch.accentColor
        : group.accentColor,
    memberIds: nextMembers,
    adminIds: nextAdmins,
    isPublic: patch.isPublic ?? group.isPublic,
    permissions: patch.permissions ?? group.permissions ?? DEFAULT_GROUP_PERMISSIONS,
    slowModeSec: nextSlowMode,
    restrictedMemberIds: nextRestricted,
    bannedIds: nextBanned,
    updatedAt: serverTimestamp(),
  };

  if (patch.photoUrl === '') {
    payload.photoUrl = deleteField();
  } else {
    const nextPhoto = patch.photoUrl !== undefined ? patch.photoUrl : group.photoUrl;
    if (nextPhoto && nextPhoto.trim()) {
      payload.photoUrl = nextPhoto.trim().slice(0, BLUEPRINT_LIMITS.AVATAR_URL_MAX);
    }
  }

  if (!auth.currentUser && isLocalGuestModeActive()) {
    guestUpdateGroupProfile(group.id, {
      name: cleanName,
      description: (patch.description ?? group.description ?? '').trim().slice(0, BLUEPRINT_LIMITS.GROUP_DESC_MAX),
      category: (patch.category ?? group.category ?? '').trim().slice(0, BLUEPRINT_LIMITS.GROUP_CATEGORY_MAX),
      accentColor:
        patch.accentColor && BLUEPRINT_LIMITS.ACCENT_COLOR_PATTERN.test(patch.accentColor)
          ? patch.accentColor
          : group.accentColor,
      memberIds: nextMembers,
      adminIds: nextAdmins,
      isPublic: patch.isPublic ?? group.isPublic,
      permissions: patch.permissions ?? group.permissions ?? DEFAULT_GROUP_PERMISSIONS,
      slowModeSec: nextSlowMode,
      restrictedMemberIds: nextRestricted,
      bannedIds: nextBanned,
      ...(patch.photoUrl !== undefined ? { photoUrl: patch.photoUrl || undefined } : {}),
    });
    return;
  }

  try {
    await updateDoc(doc(db, 'groups', group.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `groups/${group.id}`);
  }
}

export async function transferGroupOwnership(
  group: GroupDoc,
  newOwnerId: string
): Promise<void> {
  if (!newOwnerId || newOwnerId === group.ownerId) {
    throw new Error('Select a different member to transfer ownership');
  }
  if (!group.memberIds.includes(newOwnerId)) {
    throw new Error('New owner must already be a member');
  }
  const nextAdmins = Array.from(new Set([newOwnerId, ...group.adminIds])).slice(0, 20);
  const nextMembers = Array.from(new Set([newOwnerId, ...group.memberIds])).slice(0, 250);
  try {
    await updateDoc(doc(db, 'groups', group.id), {
      ownerId: newOwnerId,
      adminIds: nextAdmins,
      memberIds: nextMembers,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `groups/${group.id}`);
  }
}

export async function kickOrBanGroupMember(params: {
  group: GroupDoc;
  targetUid: string;
  ban?: boolean;
}): Promise<void> {
  const { group, targetUid, ban = false } = params;
  if (targetUid === group.ownerId) {
    throw new Error('Cannot remove the group owner');
  }
  const nextBanned = ban
    ? Array.from(new Set([...(group.bannedIds || []), targetUid])).slice(0, 250)
    : group.bannedIds || [];
  await updateGroupProfileDoc(group, {
    memberIds: group.memberIds.filter((id) => id !== targetUid),
    adminIds: group.adminIds.filter((id) => id !== targetUid),
    restrictedMemberIds: (group.restrictedMemberIds || []).filter((id) => id !== targetUid),
    bannedIds: nextBanned,
  });
}

export async function unbanGroupMember(group: GroupDoc, targetUid: string): Promise<void> {
  await updateGroupProfileDoc(group, {
    bannedIds: (group.bannedIds || []).filter((id) => id !== targetUid),
  });
}

export async function toggleGroupMemberMute(params: {
  group: GroupDoc;
  targetUid: string;
  muted: boolean;
}): Promise<void> {
  const { group, targetUid, muted } = params;
  if (targetUid === group.ownerId) return;
  const current = group.restrictedMemberIds || [];
  const next = muted
    ? Array.from(new Set([...current, targetUid]))
    : current.filter((id) => id !== targetUid);
  await updateGroupProfileDoc(group, { restrictedMemberIds: next });
}

export async function toggleGroupMemberAdmin(params: {
  group: GroupDoc;
  targetUid: string;
  makeAdmin: boolean;
}): Promise<void> {
  const { group, targetUid, makeAdmin } = params;
  if (targetUid === group.ownerId) return;
  const nextAdmins = makeAdmin
    ? Array.from(new Set([...group.adminIds, targetUid])).slice(0, 20)
    : group.adminIds.filter((id) => id !== targetUid);
  await updateGroupProfileDoc(group, { adminIds: nextAdmins });
}

export async function toggleGroupPin(params: {
  groupId: string;
  uid: string;
  messageId: string | null;
  preview?: string;
}): Promise<void> {
  if (!auth.currentUser && isLocalGuestModeActive()) {
    guestToggleGroupPin(params.groupId, params.messageId, params.preview, params.uid);
    return;
  }
  const path = `groups/${params.groupId}`;
  try {
    await updateDoc(doc(db, 'groups', params.groupId), {
      pinnedMessageId: params.messageId ? params.messageId.slice(0, 128) : deleteField(),
      pinnedPreview:
        params.messageId && params.preview
          ? params.preview.trim().slice(0, 140)
          : deleteField(),
      pinnedByUid: params.messageId ? params.uid.slice(0, 128) : deleteField(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function joinPublicCommunity(groupId: string, uid: string): Promise<void> {
  if (!auth.currentUser && isLocalGuestModeActive()) return;
  try {
    await updateDoc(doc(db, 'groups', groupId), {
      memberIds: arrayUnion(uid),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `groups/${groupId}`);
  }
}

export async function leaveGroupOrCommunity(groupId: string, uid: string): Promise<void> {
  if (!auth.currentUser && isLocalGuestModeActive()) return;
  try {
    await updateDoc(doc(db, 'groups', groupId), {
      memberIds: arrayRemove(uid),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `groups/${groupId}`);
  }
}

export async function sendGroupTextMessage(params: {
  group: GroupDoc;
  sender: UserPublicProfile;
  text: string;
  replyTo?: ReplyQuote;
  forwardedFrom?: string;
}): Promise<void> {
  const trimmed = params.text.trim();
  if (!trimmed) return;
  if (trimmed.length > 8000) throw new Error('Message exceeds maximum allowed length');
  if (!auth.currentUser && isLocalGuestModeActive()) {
    guestSendGroupMessage({
      groupId: params.group.id,
      sender: params.sender,
      text: trimmed,
      replyTo: params.replyTo,
      forwardedFrom: params.forwardedFrom,
    });
    return;
  }

  const aesKey = await importGroupSymmetricAesKey(params.group.groupKey);
  const { ciphertext, iv } = await encryptText(
    aesKey,
    encodeEncryptedEnvelope(trimmed, params.replyTo)
  );
  const msgId = `gmsg_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

  const payload: Record<string, unknown> = {
    id: msgId,
    groupId: params.group.id,
    senderId: params.sender.uid,
    senderName: params.sender.displayName.slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX),
    ciphertext,
    iv,
    createdAt: serverTimestamp(),
  };
  if (params.sender.avatarUrl) {
    payload.senderAvatarUrl = params.sender.avatarUrl.slice(0, BLUEPRINT_LIMITS.AVATAR_URL_MAX);
  }
  if (params.sender.verifiedBadge) {
    payload.senderBadge = params.sender.verifiedBadge;
  }
  if (params.forwardedFrom && params.forwardedFrom.trim()) {
    payload.forwardedFrom = params.forwardedFrom.trim().slice(0, 80);
  }

  try {
    await setDoc(doc(db, 'groups', params.group.id, 'messages', msgId), payload);
    await updateDoc(doc(db, 'groups', params.group.id), {
      lastMessagePreview: `${params.sender.displayName.split(' ')[0]}: Encrypted message`.slice(0, BLUEPRINT_LIMITS.LAST_PREVIEW_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `groups/${params.group.id}/messages/${msgId}`);
  }

  const recipientUids = params.group.memberIds.filter((id) => id !== params.sender.uid);
  if (recipientUids.length > 0) {
    void dispatchBackgroundPush({
      kind: 'group-message',
      eventType: 'msg:new',
      eventId: msgId,
      groupId: params.group.id,
      groupName: params.group.name,
      recipientUids,
      senderDisplayName: params.sender.displayName,
    });
  }
}

export async function editGroupMessage(params: {
  group: GroupDoc;
  messageId: string;
  nextText: string;
  replyTo?: ReplyQuote;
}): Promise<void> {
  const trimmed = params.nextText.trim();
  if (!trimmed) throw new Error('Edited message cannot be empty');
  if (trimmed.length > 8000) throw new Error('Message exceeds maximum allowed length');
  if (!auth.currentUser && isLocalGuestModeActive()) {
    guestEditGroupMessage(params.messageId, trimmed);
    return;
  }

  const aesKey = await importGroupSymmetricAesKey(params.group.groupKey);
  const { ciphertext, iv } = await encryptText(
    aesKey,
    encodeEncryptedEnvelope(trimmed, params.replyTo)
  );
  const path = `groups/${params.group.id}/messages/${params.messageId}`;
  try {
    await updateDoc(doc(db, 'groups', params.group.id, 'messages', params.messageId), {
      ciphertext,
      iv,
      editedAtMs: Date.now(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function forwardMessageToTargets(params: {
  sender: UserPublicProfile;
  myPrivateKey: CryptoKey;
  text: string;
  forwardedFrom: string;
  targetPeers: UserPublicProfile[];
  targetGroups: GroupDoc[];
}): Promise<number> {
  const { sender, myPrivateKey, text, forwardedFrom, targetPeers, targetGroups } = params;
  const cleanText = text.trim();
  if (!cleanText) throw new Error('Nothing to forward');

  let sentCount = 0;
  for (const peer of targetPeers) {
    if (!peer.publicKeyJwk) continue;
    await sendEncryptedTextMessage({
      myUid: sender.uid,
      myDisplayName: sender.displayName,
      myPublicKeyX: sender.publicKeyJwk?.x,
      peer,
      myPrivateKey,
      text: cleanText,
      forwardedFrom,
    });
    sentCount += 1;
  }
  for (const group of targetGroups) {
    await sendGroupTextMessage({
      group,
      sender,
      text: cleanText,
      forwardedFrom,
    });
    sentCount += 1;
  }
  return sentCount;
}

export async function sendGroupAttachmentWithProgress(params: {
  file: File;
  group: GroupDoc;
  sender: UserPublicProfile;
  caption?: string;
  replyTo?: ReplyQuote;
  signal?: AbortSignal;
  onOptimisticStart: (pendingMsg: DecryptedGroupMessage) => void;
  onLocalProgress?: (messageId: string, progress: number, bytesTransferred: number, speedBps: number) => void;
  onLocalError?: (messageId: string, errorMessage: string) => void;
}): Promise<void> {
  const { file, group, sender, caption = '', replyTo, signal, onOptimisticStart, onLocalProgress, onLocalError } = params;
  if (file.size > BLUEPRINT_LIMITS.ATTACHMENT_MAX_BYTES) {
    throw new Error('Attachment must be 100 MB or smaller');
  }

  const attachmentId = `att_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const messageId = `gmsg_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const cleanName = file.name.slice(0, BLUEPRINT_LIMITS.ATTACHMENT_NAME_MAX) || 'attachment';
  const cleanMime = (file.type || 'application/octet-stream').slice(0, BLUEPRINT_LIMITS.ATTACHMENT_MIME_MAX);
  const totalBytes = Math.max(1, file.size);
  const startedAt = Date.now();
  const recipientIds = group.memberIds.filter((id) => id !== sender.uid);

  onOptimisticStart({
    id: messageId,
    groupId: group.id,
    senderId: sender.uid,
    senderName: sender.displayName,
    senderAvatarUrl: sender.avatarUrl,
    senderBadge: sender.verifiedBadge,
    text: caption.trim(),
    replyTo,
    encrypted: true,
    createdAtMs: startedAt,
    attachment: {
      id: attachmentId,
      fileName: cleanName,
      mimeType: cleanMime,
      totalBytes,
      bytesTransferred: 0,
      progress: 1,
      status: 'uploading',
      speedBps: 0,
    },
  });

  if (!auth.currentUser && isLocalGuestModeActive()) {
    const fakeSteps = [22, 54, 82, 100];
    for (const pct of fakeSteps) {
      if (signal?.aborted) {
        onLocalError?.(messageId, 'Transfer cancelled');
        throw new Error('Transfer cancelled');
      }
      await new Promise((r) => window.setTimeout(r, 90));
      const shown = Math.round((pct / 100) * totalBytes);
      onLocalProgress?.(messageId, pct, shown, Math.max(1024 * 1024, Math.round(totalBytes / 0.4)));
    }
    const localUrl = URL.createObjectURL(file);
    const localIv = `guest_${attachmentId}`;
    decryptedAttachmentCache.set(`${group.id}:${messageId}:${localIv}`, localUrl);
    guestUpsertGroupAttachmentMessage({
      id: messageId,
      groupId: group.id,
      senderId: sender.uid,
      senderName: sender.displayName,
      senderAvatarUrl: sender.avatarUrl,
      senderBadge: sender.verifiedBadge,
      text: caption.trim(),
      replyTo,
      encrypted: true,
      createdAtMs: startedAt,
      attachment: {
        id: attachmentId,
        fileName: cleanName,
        mimeType: cleanMime,
        totalBytes,
        bytesTransferred: totalBytes,
        progress: 100,
        status: 'complete',
        fileUrl: localUrl,
        attachmentIv: localIv,
      },
    });
    return;
  }

  if (recipientIds.length > 0) {
    realtimeClient.send('attachment:started', {
      attachmentId,
      messageId,
      conversationId: group.id,
      senderId: sender.uid,
      recipientIds,
      fileName: cleanName,
      mimeType: cleanMime,
      totalBytes,
      bytesTransferred: 0,
      progress: 1,
      speedBps: 0,
      createdAtMs: startedAt,
    });
  }

  const initPromise =
    recipientIds.length > 0 && hasExternalRelay()
      ? fetch(getRelayHttpUrl('/api/attachments/init'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({
            attachmentId,
            messageId,
            conversationId: group.id,
            senderId: sender.uid,
            recipientIds,
            fileName: cleanName,
            mimeType: cleanMime,
            totalBytes,
          }),
        })
          .then((r) => r.ok && (r.headers.get('content-type') || '').includes('application/json'))
          .catch(() => false)
      : Promise.resolve(false);

  let msgDocCreated = false;
  let httpSessionReady = false;

  try {
    const aesKey = await importGroupSymmetricAesKey(group.groupKey);
    const { ciphertext, iv } = await encryptText(
      aesKey,
      encodeEncryptedEnvelope(caption.trim(), replyTo)
    );
    const msgPayload: Record<string, unknown> = {
      id: messageId,
      groupId: group.id,
      senderId: sender.uid,
      senderName: sender.displayName.slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX),
      ciphertext,
      iv,
      attachmentId,
      attachmentName: cleanName,
      attachmentMime: cleanMime,
      attachmentSize: totalBytes,
      attachmentStatus: 'uploading',
      createdAt: serverTimestamp(),
    };
    if (sender.avatarUrl) msgPayload.senderAvatarUrl = sender.avatarUrl;
    if (sender.verifiedBadge) msgPayload.senderBadge = sender.verifiedBadge;

    await setDoc(doc(db, 'groups', group.id, 'messages', messageId), msgPayload);
    msgDocCreated = true;

    httpSessionReady = await initPromise;
    const rawBuffer = await file.arrayBuffer();
    const { encryptedBuffer, iv: attachmentIv } = await encryptBytes(aesKey, rawBuffer);
    const encBytes = new Uint8Array(encryptedBuffer);
    const encTotal = encBytes.byteLength;

    const persistToFirestoreChunks = encTotal <= BLUEPRINT_LIMITS.ATTACHMENT_MAX_BYTES + 16384;
    const chunkSize = persistToFirestoreChunks
      ? Math.min(500 * 1024, Math.max(4096, Math.ceil(encTotal / 4)))
      : Math.max(4096, Math.ceil(encTotal / 6));
    const totalChunks = Math.max(1, Math.ceil(encTotal / chunkSize));

    let httpUploadOk = httpSessionReady;
    const uploadStart = Date.now();
    let completedChunks = 0;
    const concurrency = httpUploadOk ? 1 : 4;

    const uploadGroupChunk = async (idx: number) => {
      if (signal?.aborted) throw new Error('Transfer cancelled');
      const start = idx * chunkSize;
      const end = Math.min(encTotal, start + chunkSize);
      const slice = encBytes.slice(start, end);
      const tasks: Promise<void>[] = [];

      if (httpUploadOk) {
        tasks.push(
          fetch(getRelayHttpUrl(`/api/attachments/${encodeURIComponent(attachmentId)}/chunk-bin`), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/octet-stream',
              'x-chunk-index': String(idx),
            },
            signal,
            body: slice,
          })
            .then((r) => {
              if (!r.ok) httpUploadOk = false;
            })
            .catch(() => {
              httpUploadOk = false;
            })
        );
      }

      if (persistToFirestoreChunks) {
        const chunkId = `chk_${String(idx).padStart(4, '0')}`;
        tasks.push(
          setDoc(doc(db, 'groups', group.id, 'messages', messageId, 'chunks', chunkId), {
            id: chunkId,
            messageId,
            index: idx,
            dataBase64: bytesToBase64(slice),
            createdAt: serverTimestamp(),
          })
        );
      }

      await Promise.all(tasks);

      if (!httpUploadOk && !persistToFirestoreChunks) {
        throw new Error('Attachment exceeds the 100 MB encrypted size limit.');
      }

      completedChunks += 1;
      const elapsedSec = Math.max(0.05, (Date.now() - uploadStart) / 1000);
      const ratio = Math.min(1, completedChunks / totalChunks);
      const shownBytes = Math.round(ratio * totalBytes);
      const speedBps = Math.round(shownBytes / elapsedSec);
      const pct = Math.min(99, Math.max(2, Math.round(ratio * 100)));

      onLocalProgress?.(messageId, pct, shownBytes, speedBps);
      if (recipientIds.length > 0) {
        realtimeClient.send('attachment:progress', {
          attachmentId,
          messageId,
          conversationId: group.id,
          recipientIds,
          bytesTransferred: shownBytes,
          totalBytes,
          progress: pct,
          speedBps,
        });
      }
    };

    for (let baseIdx = 0; baseIdx < totalChunks; baseIdx += concurrency) {
      const batch: Promise<void>[] = [];
      for (let offset = 0; offset < concurrency && baseIdx + offset < totalChunks; offset++) {
        batch.push(uploadGroupChunk(baseIdx + offset));
      }
      await Promise.all(batch);
    }

    let completedFileUrl = 'firestore://chunks';
    if (httpUploadOk) {
      const completeRes = await fetch(getRelayHttpUrl(`/api/attachments/${encodeURIComponent(attachmentId)}/complete`), {
        method: 'POST',
        signal,
      }).catch(() => null);
      if (completeRes?.ok && (completeRes.headers.get('content-type') || '').includes('application/json')) {
        const completed = (await completeRes.json()) as { fileUrl?: string };
        if (completed.fileUrl) completedFileUrl = completed.fileUrl.slice(0, BLUEPRINT_LIMITS.ATTACHMENT_URL_MAX);
      }
    }

    const localObjectUrl = URL.createObjectURL(file);
    decryptedAttachmentCache.set(`${group.id}:${messageId}:${attachmentIv}`, localObjectUrl);

    await updateDoc(doc(db, 'groups', group.id, 'messages', messageId), {
      attachmentStatus: 'complete',
      attachmentUrl: completedFileUrl,
      attachmentIv,
    });
    await updateDoc(doc(db, 'groups', group.id), {
      lastMessagePreview: `${sender.displayName.split(' ')[0]} sent ${cleanName}`.slice(0, BLUEPRINT_LIMITS.LAST_PREVIEW_MAX),
      updatedAt: serverTimestamp(),
    });

    if (recipientIds.length > 0) {
      realtimeClient.send('attachment:complete', {
        attachmentId,
        messageId,
        conversationId: group.id,
        recipientIds,
        fileUrl: completedFileUrl,
        attachmentIv,
        totalBytes,
      });
    }
  } catch (err) {
    const wasCancelled =
      Boolean(signal?.aborted) ||
      (err instanceof Error && err.message === 'Transfer cancelled');
    const message = wasCancelled
      ? 'Transfer cancelled'
      : formatAppError(err, 'Attachment upload failed');
    onLocalError?.(messageId, message);

    if (recipientIds.length > 0) {
      realtimeClient.send('attachment:error', {
        attachmentId,
        messageId,
        conversationId: group.id,
        recipientIds,
        errorMessage: message,
      });
    }

    if (httpSessionReady) {
      await fetch(getRelayHttpUrl(`/api/attachments/${encodeURIComponent(attachmentId)}/fail`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ errorMessage: message }),
      }).catch(() => {});
    }

    if (msgDocCreated) {
      if (wasCancelled) {
        await deleteGroupMessage(group.id, messageId).catch(() => {});
      } else {
        await updateDoc(doc(db, 'groups', group.id, 'messages', messageId), {
          attachmentStatus: 'error',
        }).catch(() => {});
      }
    }
    throw new Error(message);
  }
}

// === 1:1 & Multi-Participant Calls ===

export const CALL_RING_TIMEOUT_MS = 45_000;

export function isCallSessionExpired(call: CallSessionDoc, nowMs = Date.now()): boolean {
  if (call.status !== 'ringing') return false;
  if (typeof call.expiresAtMs === 'number' && call.expiresAtMs > 0) {
    return nowMs > call.expiresAtMs;
  }
  const createdMs = call.createdAt?.toMillis?.();
  if (typeof createdMs === 'number' && createdMs > 0) {
    return nowMs - createdMs > 60_000;
  }
  return false;
}

export async function startCallSessionDoc(params: {
  callerId: string;
  callerDisplayName?: string;
  calleeId: string;
  participantIds?: string[];
  isGroupCall?: boolean;
  groupId?: string;
  groupName?: string;
  mode: 'audio' | 'video';
  relayOnly: boolean;
}): Promise<CallSessionDoc> {
  const callId = `call_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const roomToken = `rl_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const callerStreamToken = `st_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const calleeStreamToken = `st_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const expiresAtMs = Date.now() + CALL_RING_TIMEOUT_MS;

  const allParticipants = Array.from(
    new Set([params.callerId, params.calleeId, ...(params.participantIds || [])].filter(Boolean))
  ).slice(0, 12);

  const payload: Record<string, unknown> = {
    id: callId,
    callerId: params.callerId,
    calleeId: params.calleeId,
    participantIds: allParticipants,
    activeParticipantIds: [params.callerId],
    isGroupCall: Boolean(params.isGroupCall || allParticipants.length > 2),
    roomToken,
    callerStreamToken,
    calleeStreamToken,
    mode: params.mode,
    status: 'ringing',
    expiresAtMs,
    relayOnly: params.relayOnly,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (params.groupId) payload.groupId = params.groupId;
  if (params.groupName) payload.groupName = params.groupName.slice(0, BLUEPRINT_LIMITS.GROUP_NAME_MAX);

  const callPath = `calls/${callId}`;
  try {
    await setDoc(doc(db, 'calls', callId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, callPath);
  }

  const recipientUids = allParticipants.filter((id) => id !== params.callerId);
  if (recipientUids.length > 0) {
    void dispatchBackgroundPush({
      kind: 'call',
      eventType: 'call:ringing',
      eventId: `call:ring:${callId}`,
      callId,
      recipientUids,
      mode: params.mode,
      expiresAtMs,
      senderDisplayName: params.callerDisplayName || 'AirHub Contact',
      groupName: params.groupName,
    });
  }

  return {
    ...(payload as unknown as CallSessionDoc),
    createdAt: null,
    updatedAt: null,
  };
}

export async function acceptCallSessionDoc(callId: string, uid?: string): Promise<void> {
  const callPath = `calls/${callId}`;
  try {
    const snap = await getDocFromServer(doc(db, 'calls', callId)).catch(() =>
      getDoc(doc(db, 'calls', callId))
    );
    if (!snap.exists()) {
      throw new Error('Call session no longer exists');
    }
    const existing = snap.data() as CallSessionDoc;
    if (existing.status === 'ended') {
      throw new Error('This call has already ended');
    }
    if (isCallSessionExpired(existing)) {
      await expireStaleRingingCall(existing).catch(() => {});
      throw new Error('Incoming call invitation expired');
    }

    if (uid) {
      await updateDoc(doc(db, 'calls', callId), {
        status: 'active',
        activeParticipantIds: arrayUnion(uid),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'calls', callId), {
        status: 'active',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('expired') ||
        error.message.includes('already ended') ||
        error.message.includes('no longer exists'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, callPath);
  }
}

export async function inviteParticipantToCallDoc(callId: string, newUid: string): Promise<void> {
  const callPath = `calls/${callId}`;
  try {
    await updateDoc(doc(db, 'calls', callId), {
      participantIds: arrayUnion(newUid),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, callPath);
  }
}

export async function leaveMultiCallSessionDoc(
  call: CallSessionDoc,
  uid: string,
  explicitReason?: CallEndReason
): Promise<void> {
  if (call.status === 'ended') return;
  const callPath = `calls/${call.id}`;
  const remainingActive = (call.activeParticipantIds || []).filter((id) => id !== uid);
  const shouldEnd =
    !call.isGroupCall && (call.participantIds?.length || 2) <= 2
      ? true
      : remainingActive.length === 0 || (call.callerId === uid && call.status === 'ringing');

  const endReason: CallEndReason =
    explicitReason ||
    (call.status === 'ringing'
      ? call.callerId === uid
        ? 'cancelled'
        : 'declined'
      : 'hangup');

  try {
    if (shouldEnd) {
      await updateDoc(doc(db, 'calls', call.id), {
        activeParticipantIds: remainingActive,
        status: 'ended',
        endReason,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'calls', call.id), {
        activeParticipantIds: remainingActive,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    // Gracefully ignore terminal-state lock if peer already ended simultaneously
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (msg.includes('permission') || msg.includes('insufficient')) {
      const latest = await getDoc(doc(db, 'calls', call.id)).catch(() => null);
      if (latest?.exists() && (latest.data() as CallSessionDoc).status === 'ended') {
        return;
      }
    }
    handleFirestoreError(error, OperationType.UPDATE, callPath);
  }

  if (shouldEnd) {
    const others = (call.participantIds || [call.callerId, call.calleeId]).filter(
      (id) => id && id !== uid
    );
    if (others.length > 0) {
      const eventType =
        endReason === 'missed'
          ? 'call:missed'
          : endReason === 'expired'
          ? 'call:expired'
          : 'call:cancelled';
      void dispatchBackgroundPush({
        kind: 'call',
        eventType,
        eventId: `call:end:${call.id}:${endReason}`,
        callId: call.id,
        recipientUids: others,
        mode: call.mode,
      });
    }
  }
}

export async function declineCallById(callId: string, uid: string): Promise<void> {
  const snap = await getDocFromServer(doc(db, 'calls', callId)).catch(() =>
    getDoc(doc(db, 'calls', callId))
  );
  if (!snap.exists()) return;
  const call = snap.data() as CallSessionDoc;
  if (call.status === 'ended') return;
  await leaveMultiCallSessionDoc(call, uid, 'declined');
}

export async function expireStaleRingingCall(
  call: CallSessionDoc,
  reason: CallEndReason = 'missed'
): Promise<void> {
  if (call.status !== 'ringing') return;
  try {
    await updateDoc(doc(db, 'calls', call.id), {
      status: 'ended',
      endReason: reason,
      updatedAt: serverTimestamp(),
    });
    const others = (call.participantIds || [call.callerId, call.calleeId]).filter(Boolean);
    if (others.length > 0) {
      void dispatchBackgroundPush({
        kind: 'call',
        eventType: reason === 'missed' ? 'call:missed' : 'call:expired',
        eventId: `call:end:${call.id}:${reason}`,
        callId: call.id,
        recipientUids: others,
        mode: call.mode,
      });
    }
  } catch {
    // Ignore concurrent call state updates
  }
}

export async function syncMissedStateFromServer(uid: string): Promise<{
  calls: CallSessionDoc[];
  conversationIds: string[];
}> {
  const convIds: string[] = [];
  const callMap = new Map<string, CallSessionDoc>();

  try {
    const [convSnap, callerSnap, calleeSnap, partSnap] = await Promise.all([
      getDocsFromServer(query(collection(db, 'conversations'), where('participants', 'array-contains', uid))),
      getDocsFromServer(query(collection(db, 'calls'), where('callerId', '==', uid))),
      getDocsFromServer(query(collection(db, 'calls'), where('calleeId', '==', uid))),
      getDocsFromServer(query(collection(db, 'calls'), where('participantIds', 'array-contains', uid))),
    ]);

    convSnap.forEach((d) => convIds.push(d.id));
    for (const s of [callerSnap, calleeSnap, partSnap]) {
      s.forEach((d) => callMap.set(d.id, d.data() as CallSessionDoc));
    }

    // Also pull latest encrypted message heads for active conversations if needed
    await Promise.all(
      convIds.slice(0, 12).map((cid) =>
        getDocsFromServer(
          query(collection(db, 'conversations', cid, 'messages'), where('recipientId', '==', uid))
        ).catch(() => null)
      )
    );
  } catch {
    // Offline or fallback to cached Firestore snapshots
  }

  return {
    calls: Array.from(callMap.values()),
    conversationIds: convIds,
  };
}

export async function updateCallRelayDoc(callId: string, relayOnly: boolean): Promise<void> {
  const callPath = `calls/${callId}`;
  try {
    await updateDoc(doc(db, 'calls', callId), {
      relayOnly,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, callPath);
  }
}

export async function endCallSessionDoc(
  callId: string,
  endReason: CallEndReason = 'hangup'
): Promise<void> {
  const callPath = `calls/${callId}`;
  try {
    await updateDoc(doc(db, 'calls', callId), {
      status: 'ended',
      endReason,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, callPath);
  }
}

export async function createStatusUpdateDoc(params: {
  author: UserPublicProfile;
  text: string;
  bgColor: string;
}): Promise<StatusUpdateDoc> {
  const cleanText = params.text.trim().slice(0, 280);
  if (!cleanText) throw new Error('Status text cannot be empty');
  if (!auth.currentUser && isLocalGuestModeActive()) {
    return guestCreateStatus({ author: params.author, text: cleanText, bgColor: params.bgColor });
  }
  const statusId = `st_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const bgColor = /^#[0-9A-Fa-f]{6}$/.test(params.bgColor) ? params.bgColor : '#1DAB61';
  const expiresAtMs = Date.now() + 24 * 60 * 60 * 1000;

  const payload: Record<string, unknown> = {
    id: statusId,
    authorId: params.author.uid,
    authorName: params.author.displayName.slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX),
    text: cleanText,
    bgColor,
    isPublic: true,
    expiresAtMs,
    createdAt: serverTimestamp(),
  };

  if (params.author.avatarUrl && params.author.avatarUrl.length <= BLUEPRINT_LIMITS.AVATAR_URL_MAX) {
    payload.authorAvatarUrl = params.author.avatarUrl;
  }
  if (params.author.verifiedBadge) {
    payload.authorBadge = params.author.verifiedBadge;
  }

  const path = `statuses/${statusId}`;
  try {
    await setDoc(doc(db, 'statuses', statusId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return {
    id: statusId,
    authorId: params.author.uid,
    authorName: params.author.displayName,
    authorAvatarUrl: params.author.avatarUrl,
    authorBadge: params.author.verifiedBadge,
    text: cleanText,
    bgColor,
    isPublic: true,
    expiresAtMs,
    createdAt: null,
  };
}

export async function deleteStatusUpdateDoc(statusId: string): Promise<void> {
  if (!auth.currentUser && isLocalGuestModeActive()) {
    guestDeleteStatus(statusId);
    return;
  }
  const path = `statuses/${statusId}`;
  try {
    await deleteDoc(doc(db, 'statuses', statusId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteConversationMessage(
  conversationId: string,
  messageId: string,
  updatedLastPreview?: string
): Promise<void> {
  if (!auth.currentUser && isLocalGuestModeActive()) {
    guestDeleteDirectMessage(messageId);
    return;
  }
  const msgPath = `conversations/${conversationId}/messages/${messageId}`;
  try {
    const chunksSnap = await getDocs(
      collection(db, 'conversations', conversationId, 'messages', messageId, 'chunks')
    );
    if (!chunksSnap.empty) {
      await Promise.all(chunksSnap.docs.map((d) => deleteDoc(d.ref)));
    }
    await deleteDoc(doc(db, 'conversations', conversationId, 'messages', messageId));
    if (updatedLastPreview !== undefined) {
      await updateDoc(doc(db, 'conversations', conversationId), {
        lastMessagePreview: updatedLastPreview.slice(0, BLUEPRINT_LIMITS.LAST_PREVIEW_MAX) || 'Message deleted',
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, msgPath);
  }
}

export async function deleteGroupMessage(
  groupId: string,
  messageId: string,
  updatedLastPreview?: string
): Promise<void> {
  if (!auth.currentUser && isLocalGuestModeActive()) {
    guestDeleteGroupMessage(messageId);
    return;
  }
  const msgPath = `groups/${groupId}/messages/${messageId}`;
  try {
    const chunksSnap = await getDocs(
      collection(db, 'groups', groupId, 'messages', messageId, 'chunks')
    );
    if (!chunksSnap.empty) {
      await Promise.all(chunksSnap.docs.map((d) => deleteDoc(d.ref)));
    }
    await deleteDoc(doc(db, 'groups', groupId, 'messages', messageId));
    if (updatedLastPreview !== undefined) {
      await updateDoc(doc(db, 'groups', groupId), {
        lastMessagePreview: updatedLastPreview.slice(0, BLUEPRINT_LIMITS.LAST_PREVIEW_MAX) || 'Message deleted',
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, msgPath);
  }
}

export async function toggleConversationMessageReaction(
  conversationId: string,
  messageId: string,
  uid: string,
  emoji: string,
  currentEmoji?: string
): Promise<void> {
  if (!auth.currentUser && isLocalGuestModeActive()) {
    guestToggleDirectReaction(messageId, uid, emoji);
    return;
  }
  const msgPath = `conversations/${conversationId}/messages/${messageId}`;
  const cleanEmoji = emoji.trim().slice(0, 32);
  if (!cleanEmoji) return;
  try {
    await updateDoc(doc(db, 'conversations', conversationId, 'messages', messageId), {
      [`reactions.${uid}`]: currentEmoji === cleanEmoji ? deleteField() : cleanEmoji,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, msgPath);
  }
}

export async function toggleGroupMessageReaction(
  groupId: string,
  messageId: string,
  uid: string,
  emoji: string,
  currentEmoji?: string
): Promise<void> {
  if (!auth.currentUser && isLocalGuestModeActive()) {
    guestToggleGroupReaction(messageId, uid, emoji);
    return;
  }
  const msgPath = `groups/${groupId}/messages/${messageId}`;
  const cleanEmoji = emoji.trim().slice(0, 32);
  if (!cleanEmoji) return;
  try {
    await updateDoc(doc(db, 'groups', groupId, 'messages', messageId), {
      [`reactions.${uid}`]: currentEmoji === cleanEmoji ? deleteField() : cleanEmoji,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, msgPath);
  }
}



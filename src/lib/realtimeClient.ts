import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  AccountType,
  AvailabilityStatus,
  BADGE_TIER_CONFIG,
  BadgeTier,
  CallSessionDoc,
  ChatThemeId,
  DecryptedGroupMessage,
  DecryptedMessage,
  GroupDoc,
  GroupKind,
  PublicKeyJwk,
  SUPER_ADMIN_EMAIL,
  StatusUpdateDoc,
  SyncedPrivateKeyJwk,
  UserPrivateAccount,
  UserPublicProfile,
} from '../types/chat';
import {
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
import {
  getRelayHttpUrl,
  getRelayWsUrl,
  hasExternalRelay,
  resolveMediaUrl,
} from './relayConfig';

export type RealtimeEventHandler = (event: string, payload: unknown) => void;

export class RealtimeClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private accountId: string | null = null;
  private handlers = new Set<RealtimeEventHandler>();
  private shouldReconnect = true;
  private onlineAccounts = new Set<string>();
  private consecutiveFailures = 0;
  private openedOnce = false;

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
      openedThisAttempt = true;
      this.openedOnce = true;
      this.consecutiveFailures = 0;
      if (this.accountId) {
        this.send('presence:hello', { accountId: this.accountId });
      }
      this.emitLocal('ws:connected', { connected: true });
    };

    ws.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(evt.data as string) as { event: string; payload: unknown };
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
      this.onlineAccounts.clear();
      this.emitLocal('ws:disconnected', { connected: false });
      if (!this.shouldReconnect) return;

      if (!openedThisAttempt) {
        this.consecutiveFailures += 1;
      }

      // On static hosts (e.g. Vercel without VITE_RELAY_URL), avoid spamming failed /ws requests.
      if (!hasExternalRelay() && !this.openedOnce && this.consecutiveFailures >= 2) {
        return;
      }

      const delayMs = Math.min(30_000, 1500 * Math.pow(2, Math.min(4, this.consecutiveFailures)));
      if (this.reconnectTimer) window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = window.setTimeout(() => this.connect(), delayMs);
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

async function compressImageToCompactDataUrl(
  file: File,
  maxLength = BLUEPRINT_LIMITS.AVATAR_URL_MAX
): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image file'));
      el.src = objectUrl;
    });

    const sizes = [40, 32, 28, 24, 20, 16];
    const mimes = ['image/webp', 'image/jpeg'];
    const qualities = [0.7, 0.5, 0.35, 0.25];

    for (const dim of sizes) {
      const canvas = document.createElement('canvas');
      canvas.width = dim;
      canvas.height = dim;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      const minSide = Math.min(img.width, img.height);
      const sx = Math.max(0, (img.width - minSide) / 2);
      const sy = Math.max(0, (img.height - minSide) / 2);
      ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, dim, dim);

      for (const mime of mimes) {
        for (const q of qualities) {
          const dataUrl = canvas.toDataURL(mime, q);
          if (dataUrl.startsWith(`data:${mime}`) && dataUrl.length <= maxLength) {
            return dataUrl;
          }
        }
      }
    }
    throw new Error('Image is too complex for serverless avatar storage. Connect VITE_RELAY_URL for HD avatars.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function uploadCustomAvatar(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please select an image file');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Image must be under 5 MB');
  }

  try {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const res = await fetch(getRelayHttpUrl('/api/avatars'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dataBase64: bytesToBase64(bytes),
        mimeType: file.type || 'image/png',
        fileName: file.name,
      }),
    });
    const ct = res.headers.get('content-type') || '';
    if (res.ok && ct.includes('application/json')) {
      const data = (await res.json()) as { avatarUrl?: string };
      if (data.avatarUrl) {
        return data.avatarUrl;
      }
    }
  } catch {
    // Static serverless host (e.g. Vercel without external Relay) falls back below
  }

  return compressImageToCompactDataUrl(file, BLUEPRINT_LIMITS.AVATAR_URL_MAX);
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
}): Promise<void> {
  const cleanName = params.displayName.trim().slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX);
  if (!cleanName) throw new Error('Display name is required');
  const cleanHandle = normalizeHandle(params.handle, cleanName);
  const cleanAccent = BLUEPRINT_LIMITS.ACCENT_COLOR_PATTERN.test(params.accentColor)
    ? params.accentColor
    : '#2563EB';
  const superAdmin = isSuperAdminEmail(params.email);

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
    publicKeyJwk: params.publicKeyJwk,
    publicKeyHistory: dedupePublicKeys([params.publicKeyJwk]),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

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
    email: params.email.trim().slice(0, BLUEPRINT_LIMITS.EMAIL_MAX),
    relayOnlyMode: false,
    autoReconnect: true,
    chatTheme: 'slate' as ChatThemeId,
    updatedAt: serverTimestamp(),
  };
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

  const nextAvatar = patch.avatarUrl !== undefined ? patch.avatarUrl : profile.avatarUrl;
  if (nextAvatar && nextAvatar.trim()) {
    updatePayload.avatarUrl = nextAvatar.trim().slice(0, BLUEPRINT_LIMITS.AVATAR_URL_MAX);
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

async function ensureConversationDoc(
  myUid: string,
  peerUid: string,
  preview: string,
  clearSenderTyping = false
): Promise<string> {
  const convId = makeConversationId(myUid, peerUid);
  const [participantA, participantB] = [myUid, peerUid].sort();
  const convRef = doc(db, 'conversations', convId);
  const convPath = `conversations/${convId}`;
  const cleanPreview = preview.slice(0, BLUEPRINT_LIMITS.LAST_PREVIEW_MAX);
  const myTypingField = participantA === myUid ? 'typingAUntil' : 'typingBUntil';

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
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const updateData: Record<string, unknown> = {
          lastMessagePreview: cleanPreview,
          updatedAt: serverTimestamp(),
        };
        if (clearSenderTyping) {
          updateData[myTypingField] = 0;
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
  isTyping: boolean
): Promise<void> {
  const convId = makeConversationId(myUid, peerUid);
  const [participantA, participantB] = [myUid, peerUid].sort();
  const myTypingField = participantA === myUid ? 'typingAUntil' : 'typingBUntil';
  const untilMs = isTyping ? Date.now() + 5500 : 0;
  const convRef = doc(db, 'conversations', convId);

  try {
    const snap = await getDoc(convRef);
    if (!snap.exists()) {
      if (!isTyping) return;
      await setDoc(convRef, {
        id: convId,
        participantA,
        participantB,
        participants: [participantA, participantB],
        lastMessagePreview: 'Encrypted chat',
        [myTypingField]: untilMs,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(convRef, {
        [myTypingField]: untilMs,
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal fallback alongside WebSocket typing:state
  }
}

export async function sendEncryptedTextMessage(params: {
  myUid: string;
  myPublicKeyX?: string;
  peer: UserPublicProfile;
  myPrivateKey: CryptoKey;
  text: string;
}): Promise<void> {
  const trimmed = params.text.trim();
  if (!trimmed) return;
  if (trimmed.length > 8000) {
    throw new Error('Message exceeds maximum allowed length');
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
  const { ciphertext, iv } = await encryptText(aesKey, trimmed);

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
  try {
    await setDoc(doc(db, 'conversations', convId, 'messages', msgId), msgDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, msgPath);
  }
}

export interface SendEncryptedAttachmentParams {
  file: File;
  myUid: string;
  myPublicKeyX?: string;
  peer: UserPublicProfile;
  myPrivateKey: CryptoKey;
  caption?: string;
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

  const initPromise = fetch(getRelayHttpUrl('/api/attachments/init'), {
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
    .catch(() => false);

  let msgDocCreated = false;
  let httpSessionReady = false;

  try {
    const myTag = myPublicKeyX || 'active';
    const aesKey = await deriveConversationAesKey(
      myPrivateKey,
      peer.publicKeyJwk,
      `${conversationId}:${myTag}:${peer.publicKeyJwk.x}`
    );
    const { ciphertext, iv } = await encryptText(aesKey, caption.trim());

    await ensureConversationDoc(myUid, peer.uid, 'Encrypted attachment');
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

    const persistToFirestoreChunks = encTotal <= 15 * 1024 * 1024;
    const chunkSize = persistToFirestoreChunks
      ? Math.min(420 * 1024, Math.max(4096, Math.ceil(encTotal / 4)))
      : encTotal > 512 * 1024
      ? 128 * 1024
      : Math.max(4096, Math.ceil(encTotal / 6));
    const totalChunks = Math.max(1, Math.ceil(encTotal / chunkSize));

    let httpUploadOk = httpSessionReady;
    const uploadStart = Date.now();

    for (let idx = 0; idx < totalChunks; idx++) {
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
        throw new Error('Unable to upload large attachment to relay storage.');
      }

      const elapsedSec = Math.max(0.05, (Date.now() - uploadStart) / 1000);
      const ratio = end / Math.max(1, encTotal);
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
    const message = formatAppError(err, 'Attachment upload failed');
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
      try {
        await updateDoc(doc(db, 'conversations', conversationId, 'messages', messageId), {
          attachmentStatus: 'error',
        });
      } catch {
        // Ignore cleanup update errors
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
  }
): Promise<void> {
  const cleanName = (patch.name ?? group.name).trim().slice(0, BLUEPRINT_LIMITS.GROUP_NAME_MAX);
  if (!cleanName) throw new Error('Group name is required');
  const nextMembers = Array.from(new Set([group.ownerId, ...(patch.memberIds ?? group.memberIds)])).slice(0, 250);
  const nextAdmins = Array.from(new Set([group.ownerId, ...(patch.adminIds ?? group.adminIds)])).slice(0, 20);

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
    updatedAt: serverTimestamp(),
  };

  const nextPhoto = patch.photoUrl !== undefined ? patch.photoUrl : group.photoUrl;
  if (nextPhoto && nextPhoto.trim()) {
    payload.photoUrl = nextPhoto.trim().slice(0, BLUEPRINT_LIMITS.AVATAR_URL_MAX);
  }

  try {
    await updateDoc(doc(db, 'groups', group.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `groups/${group.id}`);
  }
}

export async function joinPublicCommunity(groupId: string, uid: string): Promise<void> {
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
}): Promise<void> {
  const trimmed = params.text.trim();
  if (!trimmed) return;
  if (trimmed.length > 8000) throw new Error('Message exceeds maximum allowed length');

  const aesKey = await importGroupSymmetricAesKey(params.group.groupKey);
  const { ciphertext, iv } = await encryptText(aesKey, trimmed);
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

  try {
    await setDoc(doc(db, 'groups', params.group.id, 'messages', msgId), payload);
    await updateDoc(doc(db, 'groups', params.group.id), {
      lastMessagePreview: `${params.sender.displayName.split(' ')[0]}: Encrypted message`.slice(0, BLUEPRINT_LIMITS.LAST_PREVIEW_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `groups/${params.group.id}/messages/${msgId}`);
  }
}

export async function sendGroupAttachmentWithProgress(params: {
  file: File;
  group: GroupDoc;
  sender: UserPublicProfile;
  caption?: string;
  signal?: AbortSignal;
  onOptimisticStart: (pendingMsg: DecryptedGroupMessage) => void;
  onLocalProgress?: (messageId: string, progress: number, bytesTransferred: number, speedBps: number) => void;
  onLocalError?: (messageId: string, errorMessage: string) => void;
}): Promise<void> {
  const { file, group, sender, caption = '', signal, onOptimisticStart, onLocalProgress, onLocalError } = params;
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
    recipientIds.length > 0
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
    const { ciphertext, iv } = await encryptText(aesKey, caption.trim());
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

    const persistToFirestoreChunks = encTotal <= 15 * 1024 * 1024;
    const chunkSize = persistToFirestoreChunks
      ? Math.min(420 * 1024, Math.max(4096, Math.ceil(encTotal / 4)))
      : Math.max(4096, Math.ceil(encTotal / 6));
    const totalChunks = Math.max(1, Math.ceil(encTotal / chunkSize));

    let httpUploadOk = httpSessionReady;
    const uploadStart = Date.now();

    for (let idx = 0; idx < totalChunks; idx++) {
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
        throw new Error('Files over 15 MB require an active Relay server (VITE_RELAY_URL).');
      }

      const elapsedSec = Math.max(0.05, (Date.now() - uploadStart) / 1000);
      const ratio = end / Math.max(1, encTotal);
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
    const message = formatAppError(err, 'Attachment upload failed');
    onLocalError?.(messageId, message);
    if (msgDocCreated) {
      await updateDoc(doc(db, 'groups', group.id, 'messages', messageId), {
        attachmentStatus: 'error',
      }).catch(() => {});
    }
    throw new Error(message);
  }
}

// === 1:1 & Multi-Participant Calls ===

export async function startCallSessionDoc(params: {
  callerId: string;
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

  return {
    ...(payload as unknown as CallSessionDoc),
    createdAt: null,
    updatedAt: null,
  };
}

export async function acceptCallSessionDoc(callId: string, uid?: string): Promise<void> {
  const callPath = `calls/${callId}`;
  try {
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

export async function leaveMultiCallSessionDoc(call: CallSessionDoc, uid: string): Promise<void> {
  const callPath = `calls/${call.id}`;
  const remainingActive = (call.activeParticipantIds || []).filter((id) => id !== uid);
  const shouldEnd =
    !call.isGroupCall && (call.participantIds?.length || 2) <= 2
      ? true
      : remainingActive.length === 0 || (call.callerId === uid && call.status === 'ringing');

  try {
    if (shouldEnd) {
      await updateDoc(doc(db, 'calls', call.id), {
        activeParticipantIds: remainingActive,
        status: 'ended',
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'calls', call.id), {
        activeParticipantIds: remainingActive,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, callPath);
  }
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

export async function endCallSessionDoc(callId: string): Promise<void> {
  const callPath = `calls/${callId}`;
  try {
    await updateDoc(doc(db, 'calls', callId), {
      status: 'ended',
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
  const path = `statuses/${statusId}`;
  try {
    await deleteDoc(doc(db, 'statuses', statusId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}


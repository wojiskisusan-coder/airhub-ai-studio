import {
  AvailabilityStatus,
  AccountType,
  ChatThemeId,
  ConversationDoc,
  DecryptedGroupMessage,
  DecryptedMessage,
  GroupDoc,
  GroupKind,
  GroupPermissions,
  GUEST_SESSION_TTL_MS,
  PublicKeyJwk,
  ReplyQuote,
  StatusUpdateDoc,
  SyncedPrivateKeyJwk,
  UserPrivateAccount,
  UserPublicProfile,
} from '../types/chat';
import { generateGroupSymmetricKeyBase64 } from './e2ee';
import {
  BLUEPRINT_LIMITS,
  makeConversationId,
  normalizeHandle,
} from './firebase';

const LOCAL_GUEST_STORAGE_KEY = 'airhub_local_guest_session_v2';
const CONCIERGE_UID = 'airhub_concierge_official';
const SANDBOX_GROUP_ID = 'comm_guest_sandbox_lounge';

export interface LocalGuestWorkspaceState {
  profile: UserPublicProfile;
  privateSettings: UserPrivateAccount;
  conciergeProfile: UserPublicProfile;
  conversations: ConversationDoc[];
  directMessages: DecryptedMessage[];
  groups: GroupDoc[];
  groupMessages: DecryptedGroupMessage[];
  statuses: StatusUpdateDoc[];
}

type GuestStateListener = (state: LocalGuestWorkspaceState | null) => void;

const listeners = new Set<GuestStateListener>();
let memoryState: LocalGuestWorkspaceState | null = null;
const guestObjectUrls = new Map<string, string>();

function emit(): void {
  const snapshot = memoryState
    ? {
        ...memoryState,
        conversations: [...memoryState.conversations],
        directMessages: [...memoryState.directMessages],
        groups: [...memoryState.groups],
        groupMessages: [...memoryState.groupMessages],
        statuses: [...memoryState.statuses],
      }
    : null;
  for (const listener of listeners) {
    listener(snapshot);
  }
}

function persistState(state: LocalGuestWorkspaceState | null): void {
  memoryState = state;
  if (typeof localStorage === 'undefined') {
    emit();
    return;
  }
  try {
    if (!state) {
      localStorage.removeItem(LOCAL_GUEST_STORAGE_KEY);
    } else {
      const serializable: LocalGuestWorkspaceState = {
        ...state,
        directMessages: state.directMessages.slice(-80).map((m) => ({
          ...m,
          decryptionAesKey: undefined,
        })),
        groupMessages: state.groupMessages.slice(-80),
      };
      localStorage.setItem(LOCAL_GUEST_STORAGE_KEY, JSON.stringify(serializable));
    }
  } catch {
    // Ignore storage quota warnings on large guest logs
  }
  emit();
}

export function subscribeLocalGuestState(listener: GuestStateListener): () => void {
  listeners.add(listener);
  listener(loadLocalGuestState());
  return () => {
    listeners.delete(listener);
  };
}

export function loadLocalGuestState(): LocalGuestWorkspaceState | null {
  if (memoryState) {
    const exp = memoryState.profile.guestExpiresAtMs || 0;
    if (exp > Date.now()) return memoryState;
    clearLocalGuestSession();
    return null;
  }
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LOCAL_GUEST_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalGuestWorkspaceState;
    if (!parsed?.profile?.uid || !parsed.privateSettings) return null;
    if (
      parsed.profile.guestExpiresAtMs &&
      parsed.profile.guestExpiresAtMs <= Date.now()
    ) {
      localStorage.removeItem(LOCAL_GUEST_STORAGE_KEY);
      return null;
    }
    memoryState = parsed;
    return memoryState;
  } catch {
    return null;
  }
}

export function isLocalGuestModeActive(): boolean {
  return loadLocalGuestState() !== null;
}

export function cacheGuestAttachmentObjectUrl(key: string, url: string): void {
  guestObjectUrls.set(key, url);
}

export function getCachedGuestAttachmentObjectUrl(key: string): string | undefined {
  return guestObjectUrls.get(key);
}

export function clearLocalGuestSession(): void {
  memoryState = null;
  guestObjectUrls.forEach((url) => {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  });
  guestObjectUrls.clear();
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(LOCAL_GUEST_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  emit();
}

async function generateConciergePublicKey(): Promise<PublicKeyJwk> {
  try {
    const pair = await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveKey', 'deriveBits']
    );
    const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
    return {
      kty: 'EC',
      crv: 'P-256',
      x: jwk.x || '',
      y: jwk.y || '',
      ext: true,
      key_ops: [],
    };
  } catch {
    return {
      kty: 'EC',
      crv: 'P-256',
      x: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      y: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
      ext: true,
      key_ops: [],
    };
  }
}

export async function createLocalGuestSession(params: {
  uid: string;
  displayName?: string;
  publicKeyJwk: PublicKeyJwk;
  e2eeSyncedKey?: SyncedPrivateKeyJwk;
}): Promise<LocalGuestWorkspaceState> {
  const nowMs = Date.now();
  const shortTag = params.uid.slice(-4).toUpperCase();
  const cleanName = (params.displayName || `Guest ${shortTag}`)
    .trim()
    .slice(0, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX);
  const cleanHandle = normalizeHandle('', cleanName);

  const profile: UserPublicProfile = {
    uid: params.uid,
    displayName: cleanName,
    handle: cleanHandle,
    accountType: 'personal',
    role: 'Guest Explorer',
    bio: 'Instant Guest Session · End-to-End Encrypted',
    availability: 'available',
    accentColor: '#10B981',
    isGuest: true,
    guestExpiresAtMs: nowMs + GUEST_SESSION_TTL_MS,
    phoneVerified: false,
    accountStatus: 'active',
    publicKeyJwk: params.publicKeyJwk,
    publicKeyHistory: [params.publicKeyJwk],
  };

  const privateSettings: UserPrivateAccount = {
    uid: params.uid,
    email: '',
    accountStatus: 'active',
    relayOnlyMode: false,
    autoReconnect: true,
    chatTheme: 'slate',
    e2eeSyncedKey: params.e2eeSyncedKey,
    e2eeKeyHistory: params.e2eeSyncedKey ? [params.e2eeSyncedKey] : [],
  };

  const conciergePub = await generateConciergePublicKey();
  const conciergeProfile: UserPublicProfile = {
    uid: CONCIERGE_UID,
    displayName: 'AirHub Concierge',
    handle: '@airhub_welcome',
    accountType: 'hybrid',
    role: 'Encrypted Guest Lounge',
    company: 'AirHub',
    bio: 'Instant encrypted workspace guide. Try animated emojis, GIFs, voice notes, or 15MB+ file transfers!',
    availability: 'available',
    accentColor: '#1DAB61',
    verifiedBadge: 'blue',
    badgePerks: ['Verified AirHub Guide', 'Instant Guest Lounge'],
    publicKeyJwk: conciergePub,
  };

  const convId = makeConversationId(params.uid, CONCIERGE_UID);
  const starterConv: ConversationDoc = {
    id: convId,
    participantA: [params.uid, CONCIERGE_UID].sort()[0],
    participantB: [params.uid, CONCIERGE_UID].sort()[1],
    participants: [params.uid, CONCIERGE_UID].sort() as [string, string],
    lastMessagePreview: 'Welcome to AirHub Guest Mode ✨',
    requestStatus: 'accepted',
    requesterId: CONCIERGE_UID,
    recipientId: params.uid,
    messageCount: 2,
    acceptedAtMs: nowMs - 1000,
  };

  const starterMessages: DecryptedMessage[] = [
    {
      id: `msg_welcome_${nowMs}_1`,
      conversationId: convId,
      senderId: CONCIERGE_UID,
      recipientId: params.uid,
      text: `Welcome ${cleanName}! 🎉 You're in Instant Guest Mode — zero sign-up needed.`,
      encrypted: true,
      createdAtMs: nowMs - 3000,
    },
    {
      id: `msg_welcome_${nowMs}_2`,
      conversationId: convId,
      senderId: CONCIERGE_UID,
      recipientId: params.uid,
      text: `Send animated emojis 🚀🔥❤️, voice notes, or files over 15 MB right here. Link Google anytime from your Profile tab to sync across devices.`,
      encrypted: true,
      createdAtMs: nowMs - 1500,
    },
  ];

  const groupKey = generateGroupSymmetricKeyBase64();
  const sandboxGroup: GroupDoc = {
    id: SANDBOX_GROUP_ID,
    name: 'AirHub Guest Lounge',
    kind: 'community',
    description: 'Try animated reactions, polls, encrypted attachments (up to 100 MB), and group features.',
    category: 'Welcome',
    accentColor: '#1DAB61',
    ownerId: CONCIERGE_UID,
    adminIds: [CONCIERGE_UID, params.uid],
    memberIds: [CONCIERGE_UID, params.uid],
    isPublic: true,
    lastMessagePreview: 'Sandbox community ready ✨',
    groupKey,
  };

  const starterGroupMsgs: DecryptedGroupMessage[] = [
    {
      id: `gmsg_welcome_${nowMs}`,
      groupId: SANDBOX_GROUP_ID,
      senderId: CONCIERGE_UID,
      senderName: 'AirHub Concierge',
      senderBadge: 'blue',
      text: 'Welcome to the Guest Lounge! Drop a GIF, animated emoji 😎, or large file to test.',
      encrypted: true,
      createdAtMs: nowMs - 2000,
    },
  ];

  const starterStatuses: StatusUpdateDoc[] = [
    {
      id: `st_welcome_${nowMs}`,
      authorId: CONCIERGE_UID,
      authorName: 'AirHub Concierge',
      authorBadge: 'blue',
      text: 'Welcome to AirHub! ✨ Instant Guest Mode & 100 MB encrypted file sharing are active.',
      bgColor: '#1DAB61',
      isPublic: true,
      expiresAtMs: nowMs + 24 * 60 * 60 * 1000,
    },
  ];

  const nextState: LocalGuestWorkspaceState = {
    profile,
    privateSettings,
    conciergeProfile,
    conversations: [starterConv],
    directMessages: starterMessages,
    groups: [sandboxGroup],
    groupMessages: starterGroupMsgs,
    statuses: starterStatuses,
  };

  persistState(nextState);
  return nextState;
}

export function updateLocalGuestProfile(patch: {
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
  relayOnlyMode?: boolean;
  autoReconnect?: boolean;
  chatTheme?: ChatThemeId;
}): void {
  const st = loadLocalGuestState();
  if (!st) return;

  const nextProfile: UserPublicProfile = {
    ...st.profile,
    ...(patch.displayName !== undefined ? { displayName: patch.displayName.trim() || st.profile.displayName } : {}),
    ...(patch.handle !== undefined ? { handle: normalizeHandle(patch.handle, st.profile.displayName) } : {}),
    ...(patch.accountType !== undefined ? { accountType: patch.accountType } : {}),
    ...(patch.role !== undefined ? { role: patch.role } : {}),
    ...(patch.company !== undefined ? { company: patch.company } : {}),
    ...(patch.industry !== undefined ? { industry: patch.industry } : {}),
    ...(patch.skills !== undefined ? { skills: patch.skills } : {}),
    ...(patch.website !== undefined ? { website: patch.website } : {}),
    ...(patch.openToCollab !== undefined ? { openToCollab: patch.openToCollab } : {}),
    ...(patch.location !== undefined ? { location: patch.location } : {}),
    ...(patch.bio !== undefined ? { bio: patch.bio } : {}),
    ...(patch.availability !== undefined ? { availability: patch.availability } : {}),
    ...(patch.avatarUrl !== undefined ? { avatarUrl: patch.avatarUrl || undefined } : {}),
    ...(patch.accentColor !== undefined ? { accentColor: patch.accentColor } : {}),
  };

  const nextPriv: UserPrivateAccount = {
    ...st.privateSettings,
    ...(patch.relayOnlyMode !== undefined ? { relayOnlyMode: patch.relayOnlyMode } : {}),
    ...(patch.autoReconnect !== undefined ? { autoReconnect: patch.autoReconnect } : {}),
    ...(patch.chatTheme !== undefined ? { chatTheme: patch.chatTheme } : {}),
  };

  persistState({ ...st, profile: nextProfile, privateSettings: nextPriv });
}

export function guestSendDirectMessage(params: {
  myUid: string;
  peerUid: string;
  text: string;
  replyTo?: ReplyQuote;
  forwardedFrom?: string;
}): void {
  const st = loadLocalGuestState();
  if (!st) return;
  const now = Date.now();
  const convId = makeConversationId(params.myUid, params.peerUid);
  const cleanText = params.text.trim();
  if (!cleanText) return;

  const msg: DecryptedMessage = {
    id: `msg_g_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
    conversationId: convId,
    senderId: params.myUid,
    recipientId: params.peerUid,
    text: cleanText,
    replyTo: params.replyTo,
    forwardedFrom: params.forwardedFrom,
    encrypted: true,
    createdAtMs: now,
  };

  const hasConv = st.conversations.some((c) => c.id === convId);
  const nextConvs = hasConv
    ? st.conversations.map((c) =>
        c.id === convId
          ? { ...c, lastMessagePreview: cleanText.slice(0, 80), messageCount: (c.messageCount || 0) + 1 }
          : c
      )
    : [
        ...st.conversations,
        {
          id: convId,
          participantA: [params.myUid, params.peerUid].sort()[0],
          participantB: [params.myUid, params.peerUid].sort()[1],
          participants: [params.myUid, params.peerUid].sort() as [string, string],
          lastMessagePreview: cleanText.slice(0, 80),
          requestStatus: 'accepted' as const,
          requesterId: params.myUid,
          recipientId: params.peerUid,
          messageCount: 1,
        },
      ];

  persistState({
    ...st,
    conversations: nextConvs,
    directMessages: [...st.directMessages, msg],
  });

  if (params.peerUid === CONCIERGE_UID) {
    window.setTimeout(() => {
      const latest = loadLocalGuestState();
      if (!latest) return;
      const replyText =
        cleanText.toLowerCase().includes('hello') || cleanText.toLowerCase().includes('hi')
          ? 'Hey there! 👋 Everything in Guest Mode works offline/locally without Firebase permissions. Try attaching any file or GIF too!'
          : 'Received cleanly in Guest Mode ✨ When you want to chat with friends online, tap Profile → Upgrade with Google!';
      const botMsg: DecryptedMessage = {
        id: `msg_bot_${Date.now()}`,
        conversationId: convId,
        senderId: CONCIERGE_UID,
        recipientId: params.myUid,
        text: replyText,
        encrypted: true,
        createdAtMs: Date.now(),
      };
      persistState({
        ...latest,
        directMessages: [...latest.directMessages, botMsg],
      });
    }, 650);
  }
}

export function guestUpsertDirectAttachmentMessage(msg: DecryptedMessage): void {
  const st = loadLocalGuestState();
  if (!st) return;
  const idx = st.directMessages.findIndex((m) => m.id === msg.id);
  const nextMsgs =
    idx >= 0
      ? st.directMessages.map((m, i) => (i === idx ? msg : m))
      : [...st.directMessages, msg];

  const nextConvs = st.conversations.map((c) =>
    c.id === msg.conversationId
      ? {
          ...c,
          lastMessagePreview: `Attachment: ${msg.attachment?.fileName || 'File'}`.slice(0, 80),
        }
      : c
  );

  persistState({
    ...st,
    conversations: nextConvs,
    directMessages: nextMsgs,
  });
}

export function guestEditDirectMessage(messageId: string, nextText: string): void {
  const st = loadLocalGuestState();
  if (!st) return;
  persistState({
    ...st,
    directMessages: st.directMessages.map((m) =>
      m.id === messageId ? { ...m, text: nextText, editedAtMs: Date.now() } : m
    ),
  });
}

export function guestDeleteDirectMessage(messageId: string): void {
  const st = loadLocalGuestState();
  if (!st) return;
  persistState({
    ...st,
    directMessages: st.directMessages.filter((m) => m.id !== messageId),
  });
}

export function guestToggleDirectReaction(
  messageId: string,
  uid: string,
  emoji: string
): void {
  const st = loadLocalGuestState();
  if (!st) return;
  persistState({
    ...st,
    directMessages: st.directMessages.map((m) => {
      if (m.id !== messageId) return m;
      const next = { ...(m.reactions || {}) };
      if (next[uid] === emoji) delete next[uid];
      else next[uid] = emoji;
      return { ...m, reactions: next };
    }),
  });
}

export function guestToggleConversationPin(
  conversationId: string,
  messageId: string | null,
  preview?: string,
  pinnedByUid?: string
): void {
  const st = loadLocalGuestState();
  if (!st) return;
  persistState({
    ...st,
    conversations: st.conversations.map((c) =>
      c.id === conversationId
        ? {
            ...c,
            pinnedMessageId: messageId || undefined,
            pinnedPreview: messageId ? preview : undefined,
            pinnedByUid: messageId ? pinnedByUid : undefined,
          }
        : c
    ),
  });
}

export function guestCreateGroup(params: {
  ownerId: string;
  name: string;
  kind: GroupKind;
  description?: string;
  category?: string;
  photoUrl?: string;
  accentColor: string;
  memberIds: string[];
  isPublic?: boolean;
}): GroupDoc {
  const st = loadLocalGuestState();
  const groupId = `${params.kind === 'community' ? 'comm' : 'grp'}_g_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
  const grp: GroupDoc = {
    id: groupId,
    name: params.name.trim().slice(0, BLUEPRINT_LIMITS.GROUP_NAME_MAX) || 'Guest Room',
    kind: params.kind,
    description: params.description,
    category: params.category || (params.kind === 'community' ? 'Community' : 'Team'),
    photoUrl: params.photoUrl,
    accentColor: params.accentColor || '#10B981',
    ownerId: params.ownerId,
    adminIds: [params.ownerId],
    memberIds: Array.from(new Set([params.ownerId, ...params.memberIds])),
    isPublic: params.kind === 'community' ? (params.isPublic ?? true) : false,
    lastMessagePreview: params.kind === 'community' ? 'Community launched' : 'Group created',
    groupKey: generateGroupSymmetricKeyBase64(),
  };
  if (st) {
    persistState({ ...st, groups: [grp, ...st.groups] });
  }
  return grp;
}

export function guestSendGroupMessage(params: {
  groupId: string;
  sender: UserPublicProfile;
  text: string;
  replyTo?: ReplyQuote;
  forwardedFrom?: string;
}): void {
  const st = loadLocalGuestState();
  if (!st) return;
  const msg: DecryptedGroupMessage = {
    id: `gmsg_g_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
    groupId: params.groupId,
    senderId: params.sender.uid,
    senderName: params.sender.displayName,
    senderAvatarUrl: params.sender.avatarUrl,
    senderBadge: params.sender.verifiedBadge,
    text: params.text.trim(),
    replyTo: params.replyTo,
    forwardedFrom: params.forwardedFrom,
    encrypted: true,
    createdAtMs: Date.now(),
  };
  persistState({
    ...st,
    groups: st.groups.map((g) =>
      g.id === params.groupId ? { ...g, lastMessagePreview: params.text.trim().slice(0, 80) } : g
    ),
    groupMessages: [...st.groupMessages, msg],
  });
}

export function guestUpsertGroupAttachmentMessage(msg: DecryptedGroupMessage): void {
  const st = loadLocalGuestState();
  if (!st) return;
  const idx = st.groupMessages.findIndex((m) => m.id === msg.id);
  const nextMsgs =
    idx >= 0
      ? st.groupMessages.map((m, i) => (i === idx ? msg : m))
      : [...st.groupMessages, msg];
  persistState({
    ...st,
    groupMessages: nextMsgs,
  });
}

export function guestEditGroupMessage(messageId: string, nextText: string): void {
  const st = loadLocalGuestState();
  if (!st) return;
  persistState({
    ...st,
    groupMessages: st.groupMessages.map((m) =>
      m.id === messageId ? { ...m, text: nextText, editedAtMs: Date.now() } : m
    ),
  });
}

export function guestDeleteGroupMessage(messageId: string): void {
  const st = loadLocalGuestState();
  if (!st) return;
  persistState({
    ...st,
    groupMessages: st.groupMessages.filter((m) => m.id !== messageId),
  });
}

export function guestToggleGroupReaction(
  messageId: string,
  uid: string,
  emoji: string
): void {
  const st = loadLocalGuestState();
  if (!st) return;
  persistState({
    ...st,
    groupMessages: st.groupMessages.map((m) => {
      if (m.id !== messageId) return m;
      const next = { ...(m.reactions || {}) };
      if (next[uid] === emoji) delete next[uid];
      else next[uid] = emoji;
      return { ...m, reactions: next };
    }),
  });
}

export function guestToggleGroupPin(
  groupId: string,
  messageId: string | null,
  preview?: string,
  pinnedByUid?: string
): void {
  const st = loadLocalGuestState();
  if (!st) return;
  persistState({
    ...st,
    groups: st.groups.map((g) =>
      g.id === groupId
        ? {
            ...g,
            pinnedMessageId: messageId || undefined,
            pinnedPreview: messageId ? preview : undefined,
            pinnedByUid: messageId ? pinnedByUid : undefined,
          }
        : g
    ),
  });
}

export function guestUpdateGroupProfile(
  groupId: string,
  patch: Partial<GroupDoc> & { permissions?: GroupPermissions }
): void {
  const st = loadLocalGuestState();
  if (!st) return;
  persistState({
    ...st,
    groups: st.groups.map((g) => (g.id === groupId ? { ...g, ...patch } : g)),
  });
}

export function guestCreateStatus(params: {
  author: UserPublicProfile;
  text: string;
  bgColor: string;
}): StatusUpdateDoc {
  const st = loadLocalGuestState();
  const status: StatusUpdateDoc = {
    id: `st_g_${Date.now()}`,
    authorId: params.author.uid,
    authorName: params.author.displayName,
    authorAvatarUrl: params.author.avatarUrl,
    authorBadge: params.author.verifiedBadge,
    text: params.text.trim().slice(0, 280),
    bgColor: params.bgColor || '#1DAB61',
    isPublic: true,
    expiresAtMs: Date.now() + 24 * 60 * 60 * 1000,
  };
  if (st) {
    persistState({ ...st, statuses: [status, ...st.statuses] });
  }
  return status;
}

export function guestDeleteStatus(statusId: string): void {
  const st = loadLocalGuestState();
  if (!st) return;
  persistState({
    ...st,
    statuses: st.statuses.filter((s) => s.id !== statusId),
  });
}

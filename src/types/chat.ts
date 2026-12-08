import type { Timestamp } from 'firebase/firestore';

export type AvailabilityStatus = 'available' | 'in-call' | 'busy' | 'away';

export type ChatThemeId = 'slate' | 'ocean' | 'cobalt' | 'forest' | 'warm' | 'midnight';

export type AccountType = 'personal' | 'hybrid' | 'enterprise';

export type BadgeTier = 'none' | 'gold' | 'silver' | 'blue';

export const SUPER_ADMIN_EMAIL = 'mahmudnil48@gmail.com';
export const GUEST_SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
export const PHONE_VERIFICATION_GRACE_MS = 3 * 24 * 60 * 60 * 1000; // 3 days

export type AccountStatus = 'active' | 'suspended';
export type ConversationRequestStatus = 'pending' | 'accepted' | 'declined';

export interface BadgeTierMeta {
  id: BadgeTier;
  label: string;
  shortLabel: string;
  tagline: string;
  defaultPerks: string[];
}

export const BADGE_TIER_CONFIG: Record<Exclude<BadgeTier, 'none'>, BadgeTierMeta> = {
  gold: {
    id: 'gold',
    label: 'Official Gold Verified',
    shortLabel: 'Gold Verified',
    tagline: 'Executive authority, super-admin perks & highest trust tier',
    defaultPerks: [
      'Official Authority Seal',
      'Priority Mesh & TURN Relay',
      '12-Participant HD Calls',
      'Unlimited Groups & Communities',
      'Custom Branded Pro Card',
    ],
  },
  silver: {
    id: 'silver',
    label: 'Pro Silver Verified',
    shortLabel: 'Silver Verified',
    tagline: 'Verified hybrid professional & community builder',
    defaultPerks: [
      'Verified Pro Seal',
      'Priority Call Routing',
      '8-Participant Group Calls',
      'Community Host Tools',
    ],
  },
  blue: {
    id: 'blue',
    label: 'Trusted Blue Verified',
    shortLabel: 'Blue Verified',
    tagline: 'Authentic identity & cross-device encrypted trust badge',
    defaultPerks: [
      'Authentic Identity Seal',
      'Multi-Device Key Sync',
      'HD Video & Screen Share',
    ],
  },
};

export interface PublicKeyJwk {
  kty: 'EC';
  crv: 'P-256';
  x: string;
  y: string;
  ext?: boolean;
  key_ops?: string[];
}

export interface SyncedPrivateKeyJwk extends PublicKeyJwk {
  d: string;
}

export interface UserPublicProfile {
  uid: string;
  displayName: string;
  handle: string;
  accountType?: AccountType;
  role?: string;
  company?: string;
  industry?: string;
  skills?: string[];
  website?: string;
  openToCollab?: boolean;
  location?: string;
  bio?: string;
  availability: AvailabilityStatus;
  avatarUrl?: string;
  accentColor: string;
  verifiedBadge?: BadgeTier;
  badgePerks?: string[];
  badgeGrantedBy?: string;
  isGuest?: boolean;
  guestExpiresAtMs?: number;
  phoneVerified?: boolean;
  phoneVerificationRequested?: boolean;
  accountStatus?: AccountStatus;
  publicKeyJwk: PublicKeyJwk;
  publicKeyHistory?: PublicKeyJwk[];
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface UserPrivateAccount {
  uid: string;
  email: string;
  phoneNumber?: string;
  phoneVerifiedAtMs?: number;
  phoneDeadlineAtMs?: number;
  phoneVerificationRequested?: boolean;
  accountStatus?: AccountStatus;
  suspendedAtMs?: number;
  suspensionEmailSentAtMs?: number;
  relayOnlyMode: boolean;
  autoReconnect: boolean;
  chatTheme?: ChatThemeId;
  e2eeSyncedKey?: SyncedPrivateKeyJwk;
  e2eeKeyHistory?: SyncedPrivateKeyJwk[];
  updatedAt?: Timestamp | null;
}

export interface PhoneShareGrant {
  id: string;
  ownerId: string;
  viewerUid: string;
  phoneNumber: string;
  grantedAtMs?: number;
  updatedAt?: Timestamp | null;
}

export interface ReplyQuote {
  id: string;
  senderName: string;
  snippet: string;
}

export interface ConversationDoc {
  id: string;
  participantA: string;
  participantB: string;
  participants: [string, string];
  lastMessagePreview: string;
  requestStatus?: ConversationRequestStatus;
  requesterId?: string;
  recipientId?: string;
  messageCount?: number;
  acceptedAtMs?: number;
  typingAUntil?: number;
  typingBUntil?: number;
  recordingAUntil?: number;
  recordingBUntil?: number;
  pinnedMessageId?: string;
  pinnedPreview?: string;
  pinnedByUid?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface EncryptedMessageDoc {
  id: string;
  conversationId: string;
  senderId: string;
  recipientId: string;
  ciphertext: string;
  iv: string;
  e2eeVersion: number;
  senderKeyX?: string;
  recipientKeyX?: string;
  attachmentId?: string;
  attachmentName?: string;
  attachmentMime?: string;
  attachmentSize?: number;
  attachmentIv?: string;
  attachmentStatus?: 'uploading' | 'complete' | 'error';
  attachmentUrl?: string;
  reactions?: Record<string, string>;
  editedAtMs?: number;
  forwardedFrom?: string;
  createdAt?: Timestamp | null;
}

export interface AttachmentMeta {
  id: string;
  fileName: string;
  mimeType: string;
  totalBytes: number;
  bytesTransferred: number;
  progress: number; // 0..100
  status: 'uploading' | 'complete' | 'error';
  fileUrl?: string;
  attachmentIv?: string;
  speedBps?: number;
  errorMessage?: string;
}

export interface DecryptedMessage {
  id: string;
  conversationId: string;
  senderId: string;
  recipientId: string;
  text: string;
  replyTo?: ReplyQuote;
  reactions?: Record<string, string>;
  editedAtMs?: number;
  forwardedFrom?: string;
  encrypted: boolean;
  decryptionError?: boolean;
  decryptionAesKey?: CryptoKey;
  decryptionKeyTag?: string;
  createdAtMs: number;
  attachment?: AttachmentMeta;
}

export type GroupKind = 'group' | 'community';

export interface GroupPermissions {
  sendMessages: boolean;
  sendMedia: boolean;
  addMembers: boolean;
  pinMessages: boolean;
}

export const DEFAULT_GROUP_PERMISSIONS: GroupPermissions = {
  sendMessages: true,
  sendMedia: true,
  addMembers: false,
  pinMessages: false,
};

export interface GroupDoc {
  id: string;
  name: string;
  kind: GroupKind;
  description?: string;
  category?: string;
  photoUrl?: string;
  accentColor: string;
  ownerId: string;
  adminIds: string[];
  memberIds: string[];
  isPublic: boolean;
  lastMessagePreview: string;
  groupKey: string;
  pinnedMessageId?: string;
  pinnedPreview?: string;
  pinnedByUid?: string;
  permissions?: GroupPermissions;
  slowModeSec?: number;
  restrictedMemberIds?: string[];
  bannedIds?: string[];
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface GroupMessageDoc {
  id: string;
  groupId: string;
  senderId: string;
  senderName: string;
  senderAvatarUrl?: string;
  senderBadge?: BadgeTier;
  ciphertext: string;
  iv: string;
  attachmentId?: string;
  attachmentName?: string;
  attachmentMime?: string;
  attachmentSize?: number;
  attachmentIv?: string;
  attachmentStatus?: 'uploading' | 'complete' | 'error';
  attachmentUrl?: string;
  reactions?: Record<string, string>;
  editedAtMs?: number;
  forwardedFrom?: string;
  createdAt?: Timestamp | null;
}

export interface DecryptedGroupMessage {
  id: string;
  groupId: string;
  senderId: string;
  senderName: string;
  senderAvatarUrl?: string;
  senderBadge?: BadgeTier;
  text: string;
  replyTo?: ReplyQuote;
  reactions?: Record<string, string>;
  editedAtMs?: number;
  forwardedFrom?: string;
  encrypted: boolean;
  decryptionError?: boolean;
  createdAtMs: number;
  attachment?: AttachmentMeta;
}

export type CallEndReason = 'hangup' | 'declined' | 'missed' | 'expired' | 'cancelled';

export interface CallSessionDoc {
  id: string;
  callerId: string;
  calleeId: string;
  participantIds?: string[];
  activeParticipantIds?: string[];
  isGroupCall?: boolean;
  groupId?: string;
  groupName?: string;
  roomToken: string;
  callerStreamToken: string;
  calleeStreamToken: string;
  mode: 'audio' | 'video';
  status: 'ringing' | 'active' | 'ended';
  endReason?: CallEndReason;
  expiresAtMs?: number;
  relayOnly: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface PushTokenDoc {
  id: string;
  uid: string;
  tokenType: 'fcm' | 'webpush' | 'hybrid';
  fcmToken?: string;
  webPushEndpoint?: string;
  webPushP256dh?: string;
  webPushAuth?: string;
  platform: string;
  permissionState: NotificationPermission | 'unsupported';
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface RemotePeerMedia {
  uid: string;
  stream: MediaStream;
  mediaVersion: number;
  connectionState: RTCPeerConnectionState | 'connecting';
  relayed: boolean;
  micMuted: boolean;
  camMuted: boolean;
  screenSharing: boolean;
}

export interface CallTransportStats {
  state: 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'relay-active' | 'error';
  relayed: boolean | null;
  rttMs: number | null;
  lossRate: number | null;
  outgoingKbps: number | null;
  statusLabel: string;
  connectedPeerCount?: number;
}

export interface MediaDeviceChoices {
  cameras: MediaDeviceInfo[];
  microphones: MediaDeviceInfo[];
  selectedVideoId: string;
  selectedAudioId: string;
}

export interface StatusUpdateDoc {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatarUrl?: string;
  authorBadge?: BadgeTier;
  text: string;
  bgColor: string;
  isPublic: boolean;
  expiresAtMs: number;
  createdAt?: Timestamp | null;
}


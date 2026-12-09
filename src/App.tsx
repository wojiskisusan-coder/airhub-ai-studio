import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import {
  createUserWithEmailAndPassword,
  linkWithPopup,
  onAuthStateChanged,
  signInAnonymously,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Bell,
  MoreVertical,
  PhoneMissed,
  Smartphone,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  CallSessionDoc,
  ConversationDoc,
  DecryptedGroupMessage,
  DecryptedMessage,
  EncryptedMessageDoc,
  GroupDoc,
  GroupMessageDoc,
  StatusUpdateDoc,
  UserPrivateAccount,
  UserPublicProfile,
} from './types/chat';
import {
  auth,
  db,
  formatAppError,
  googleProvider,
  handleFirestoreError,
  makeConversationId,
  normalizeHandle,
  OperationType,
  testConnection,
} from './lib/firebase';
import {
  clearDerivedKeyCache,
  decryptText,
  dedupePublicKeys,
  dedupeSyncedPrivateKeys,
  deriveConversationAesKey,
  generateAndStoreIdentityKeyPair,
  ImportedIdentityEntry,
  importGroupSymmetricAesKey,
  importPrivateCryptoKey,
  importSyncedPrivateKeyJwk,
  loadAllLocalIdentityKeys,
  sanitizePublicKeyJwk,
} from './lib/e2ee';
import {
  AirHubThemeId,
  toAirHubThemeId,
  toFirestoreThemeId,
} from './lib/chatThemes';
import {
  applyAppIconAndManifest,
  getAppIconPreset,
  getSavedAppIconId,
} from './lib/appIconManager';
import {
  acceptCallSessionDoc,
  backfillPhoneDeadlineIfMissing,
  CALL_RING_TIMEOUT_MS,
  clearDecryptedAttachmentCache,
  createUserAccountDocs,
  declineCallById,
  decodeEncryptedEnvelope,
  expireStaleRingingCall,
  fetchServerPrivateSettings,
  fetchUsersByIds,
  grantPhoneShare,
  grantUserVerifiedBadge,
  isCallSessionExpired,
  isSuperAdminEmail,
  leaveMultiCallSessionDoc,
  markAccountSuspendedAndNotifyEmail,
  realtimeClient,
  respondToConversationRequest,
  revokePhoneShare,
  startCallSessionDoc,
  syncMissedStateFromServer,
  updateUserChatTheme,
  updateUserProfileDocs,
  upgradeGuestProfileToStandard,
} from './lib/realtimeClient';
import {
  clearLocalGuestSession,
  LocalGuestWorkspaceState,
  subscribeLocalGuestState,
} from './lib/guestSession';
import {
  cleanupPushTokensOnSignOut,
  syncPushSubscription,
} from './lib/fcmClient';
import { setPwaCallBusy } from './lib/pwaUpdater';
import { formatMessagePreviewText } from './lib/gifLibrary';
import {
  acquireWakeLock,
  AirHubNotificationData,
  clearAlertTitleFlash,
  clearNotificationsByTag,
  DEFAULT_NOTIFICATION_PREFS,
  deliverPushNotification,
  dismissPushPromptBanner,
  evaluateAlertCycle,
  evaluateDailyMissedCallReminders,
  getNotificationPermissionState,
  getUnseenMissedCalls,
  installWakeVisibilityListeners,
  loadNotifiedMessageIds,
  loadNotificationPrefs,
  loadRoomLastReadMap,
  markMissedCallsSeen,
  MissedCallRecord,
  NotificationPrefs,
  recordUnreadMessageTimestamp,
  releaseWakeLock,
  requestPushNotificationPermission,
  saveNotifiedMessageIds,
  saveRoomLastReadMap,
  shouldShowPushPromptBanner,
  syncMissedCallsRegistry,
  updatePwaAppBadge,
  wakeDeviceForAlert,
} from './lib/notificationEngine';
import {
  installAudioUnlockListeners,
  playMessageInChatChime,
  playMessageNotificationChime,
  stopIncomingCallRing,
  stopOutgoingRingback,
  unlockAudioEngine,
} from './lib/ringtoneEngine';
import { checkMediaPermissionStatus } from './lib/callTransport';
import { AirHubLogo } from './components/AirHubLogo';
import { AuthScreen } from './components/AuthScreen';
import { PhoneVerificationModal } from './components/PhoneVerificationModal';
import { ChatList } from './components/ChatList';
import { ChatView } from './components/ChatView';
import { FriendsPanel } from './components/FriendsPanel';
import { OfflineIndicator } from './components/OfflineIndicator';
import { VerifiedBadge, VerifiedSealSvg } from './components/VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from './components/ui/avatar';
import { Button } from './components/ui/button';
import { Toaster } from './components/ui/sonner';
import {
  AppShellShimmer,
  ChatThreadShimmer,
  FeedListShimmer,
} from './components/ui/Shimmer';
import {
  AnimatedCommunitiesIcon,
  AnimatedGlobeIcon,
  AnimatedMessageIcon,
  AnimatedPhoneRingIcon,
  AnimatedPlusFabIcon,
  AnimatedQrMatrixIcon,
  AnimatedSearchPulseIcon,
  AnimatedSettingsGearIcon,
  AnimatedShieldLockIcon,
  AnimatedStatusOrbitIcon,
  AnimatedThemeOrbIcon,
} from './components/ui/AnimatedIcons';

const UpdatesView = lazy(() =>
  import('./components/UpdatesView').then((m) => ({ default: m.UpdatesView }))
);
const CommunitiesView = lazy(() =>
  import('./components/CommunitiesView').then((m) => ({ default: m.CommunitiesView }))
);
const CallsView = lazy(() =>
  import('./components/CallsView').then((m) => ({ default: m.CallsView }))
);
const AccountHubView = lazy(() =>
  import('./components/AccountHubView').then((m) => ({ default: m.AccountHubView }))
);
const ProfileQrModal = lazy(() =>
  import('./components/ProfileQrModal').then((m) => ({ default: m.ProfileQrModal }))
);
const ContactInfoDrawer = lazy(() =>
  import('./components/ContactInfoDrawer').then((m) => ({ default: m.ContactInfoDrawer }))
);
const GroupChatView = lazy(() =>
  import('./components/GroupChatView').then((m) => ({ default: m.GroupChatView }))
);
const GroupInfoDrawer = lazy(() =>
  import('./components/GroupInfoDrawer').then((m) => ({ default: m.GroupInfoDrawer }))
);
const GlobalSearchModal = lazy(() =>
  import('./components/GlobalSearchModal').then((m) => ({ default: m.GlobalSearchModal }))
);
const GroupCreateModal = lazy(() =>
  import('./components/GroupCreateModal').then((m) => ({ default: m.GroupCreateModal }))
);
const AdminPanel = lazy(() =>
  import('./components/AdminPanel').then((m) => ({ default: m.AdminPanel }))
);
const SettingsDialog = lazy(() =>
  import('./components/SettingsDialog').then((m) => ({ default: m.SettingsDialog }))
);
const CallOverlay = lazy(() =>
  import('./components/CallOverlay').then((m) => ({ default: m.CallOverlay }))
);
const MediaPermissionModal = lazy(() =>
  import('./components/MediaPermissionModal').then((m) => ({ default: m.MediaPermissionModal }))
);
const BackgroundPermissionModal = lazy(() =>
  import('./components/BackgroundPermissionModal').then((m) => ({
    default: m.BackgroundPermissionModal,
  }))
);

interface LiveTransferOverride {
  messageId: string;
  attachmentId?: string;
  conversationId: string;
  senderId: string;
  recipientId: string;
  fileName: string;
  mimeType: string;
  totalBytes: number;
  bytesTransferred: number;
  progress: number;
  speedBps: number;
  status: 'uploading' | 'complete' | 'error';
  fileUrl?: string;
  attachmentIv?: string;
  errorMessage?: string;
  createdAtMs: number;
}

type PrimarySection = 'chats' | 'updates' | 'communities' | 'calls' | 'directory' | 'account';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [showPhoneVerifyModal, setShowPhoneVerifyModal] = useState(false);

  const [colorMode, setColorMode] = useState<'light' | 'dark'>(() => {
    if (typeof document !== 'undefined') {
      return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
    }
    return 'light';
  });

  const [profiles, setProfiles] = useState<UserPublicProfile[]>([]);
  const [extraPeers, setExtraPeers] = useState<UserPublicProfile[]>([]);
  const [ownProfile, setOwnProfile] = useState<UserPublicProfile | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [privateLoaded, setPrivateLoaded] = useState(false);
  const [firestorePrivateSettings, setFirestorePrivateSettings] = useState<UserPrivateAccount | null>(null);
  const [localGuestState, setLocalGuestState] = useState<LocalGuestWorkspaceState | null>(null);
  const [myPrivateKey, setMyPrivateKey] = useState<CryptoKey | null>(null);
  const [myPublicKeyX, setMyPublicKeyX] = useState<string | null>(null);
  const [syncedIdentityRing, setSyncedIdentityRing] = useState<ImportedIdentityEntry[]>([]);

  const [conversations, setConversations] = useState<ConversationDoc[]>([]);
  const [rawMessagesByConv, setRawMessagesByConv] = useState<Record<string, EncryptedMessageDoc[]>>({});
  const [decryptedMessages, setDecryptedMessages] = useState<DecryptedMessage[]>([]);
  const [transferOverrides, setTransferOverrides] = useState<Record<string, LiveTransferOverride>>({});
  const [activeConversationKey, setActiveConversationKey] = useState<CryptoKey | null>(null);

  const [joinedGroups, setJoinedGroups] = useState<GroupDoc[]>([]);
  const [publicCommunities, setPublicCommunities] = useState<GroupDoc[]>([]);
  const [rawMessagesByGroup, setRawMessagesByGroup] = useState<Record<string, GroupMessageDoc[]>>({});
  const [decryptedGroupMessages, setDecryptedGroupMessages] = useState<DecryptedGroupMessage[]>([]);
  const [activeGroupAesKey, setActiveGroupAesKey] = useState<CryptoKey | null>(null);
  const [statuses, setStatuses] = useState<StatusUpdateDoc[]>([]);

  const [onlineAccounts, setOnlineAccounts] = useState<string[]>([]);
  const [typingByAccount, setTypingByAccount] = useState<
    Record<string, { targetId: string | null; activity: 'typing' | 'recording' } | null>
  >({});
  const [groupTypingByGroup, setGroupTypingByGroup] = useState<
    Record<
      string,
      Record<string, { name: string; until: number; activity: 'typing' | 'recording' }>
    >
  >({});
  const [roomLastReadMap, setRoomLastReadMap] = useState<Record<string, number>>({});
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPrefs>(
    DEFAULT_NOTIFICATION_PREFS
  );
  const [unseenMissedCalls, setUnseenMissedCalls] = useState<MissedCallRecord[]>([]);
  const [showPushBanner, setShowPushBanner] = useState<boolean>(() =>
    shouldShowPushPromptBanner()
  );

  const [callerCalls, setCallerCalls] = useState<CallSessionDoc[]>([]);
  const [calleeCalls, setCalleeCalls] = useState<CallSessionDoc[]>([]);
  const [participantCalls, setParticipantCalls] = useState<CallSessionDoc[]>([]);

  const [selectedPeerId, setSelectedPeerId] = useState<string>('');
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');
  const [activeSection, setActiveSection] = useState<PrimarySection>('chats');
  const [showInfoDrawer, setShowInfoDrawer] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [backgroundPermOpen, setBackgroundPermOpen] = useState<boolean>(false);
  const [globalSearchOpen, setGlobalSearchOpen] = useState<boolean>(false);
  const [groupCreateOpen, setGroupCreateOpen] = useState<boolean>(false);
  const [adminOpen, setAdminOpen] = useState<boolean>(false);
  const [qrOpen, setQrOpen] = useState<boolean>(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [sharedPeerPhone, setSharedPeerPhone] = useState<string | null>(null);
  const [isMyPhoneSharedWithPeer, setIsMyPhoneSharedWithPeer] = useState<boolean>(false);

  const [blockedUids, setBlockedUids] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('airhub_blocked_uids');
      return saved ? (JSON.parse(saved) as string[]) : [];
    } catch {
      return [];
    }
  });

  const [mediaPrompt, setMediaPrompt] = useState<{
    mode: 'audio' | 'video';
    purpose: 'start-call' | 'start-group-call' | 'accept-call' | 'test-devices' | 'startup-setup';
    callId?: string;
    peerUid?: string;
    group?: GroupDoc;
  } | null>(null);
  const [selectedMediaDevices, setSelectedMediaDevices] = useState<{
    audioDeviceId: string;
    videoDeviceId: string;
  }>({ audioDeviceId: '', videoDeviceId: '' });

  const [localChatTheme, setLocalChatTheme] = useState<AirHubThemeId | null>(() => {
    try {
      const saved = localStorage.getItem('airhub_chat_theme');
      return saved ? toAirHubThemeId(saved) : null;
    } catch {
      return null;
    }
  });
  const typingTimersRef = useRef<Map<string, number>>(new Map());
  const keySyncInFlightRef = useRef<boolean>(false);
  const autoGoldSyncedRef = useRef<boolean>(false);
  const aesKeyCacheRef = useRef<Map<string, CryptoKey>>(new Map());
  const importedKeysRef = useRef<Map<string, CryptoKey>>(new Map());
  const deepLinkHandledRef = useRef<boolean>(false);
  const sessionBootEpochRef = useRef<number>(Date.now());
  const seenLiveMsgIdsRef = useRef<Set<string>>(new Set());
  const seenSwPushEventIdsRef = useRef<Set<string>>(new Set());
  const msgNotifArmedAtRef = useRef<number>(Date.now() + 3000);
  const roomLastReadRef = useRef<Record<string, number>>({});
  const convsLoadedRef = useRef<boolean>(false);
  const joinedGroupsLoadedRef = useRef<boolean>(false);
  const hydratedConvIdsRef = useRef<Set<string>>(new Set());
  const hydratedGroupIdsRef = useRef<Set<string>>(new Set());
  const fetchedPeerIdsRef = useRef<Set<string>>(new Set());
  const initialHistorySettledRef = useRef<boolean>(false);
  const [hydrationTick, setHydrationTick] = useState<number>(0);
  const notifiedCallIdsRef = useRef<Set<string>>(new Set());
  const expiredCallAttemptedRef = useRef<Set<string>>(new Set());
  const startupPermCheckedUidRef = useRef<string | null>(null);
  const [typingClockMs, setTypingClockMs] = useState<number>(() => Date.now());

  const isSuperAdmin = isSuperAdminEmail(firebaseUser?.email);

  const toggleColorMode = () => {
    setColorMode((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      document.documentElement.classList.toggle('dark', next === 'dark');
      try {
        localStorage.setItem('airhub_color_mode', next);
        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta) {
          const preset = getAppIconPreset(getSavedAppIconId());
          meta.setAttribute('content', next === 'dark' ? '#0B141A' : preset.themeColor);
        }
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    applyAppIconAndManifest(getSavedAppIconId());
  }, []);

  // 1. Auth State Listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (user) {
        clearLocalGuestSession();
        setLocalGuestState(null);
        sessionBootEpochRef.current = Date.now();
        msgNotifArmedAtRef.current = Date.now() + 3000;
        seenLiveMsgIdsRef.current = loadNotifiedMessageIds(user.uid);
        convsLoadedRef.current = false;
        joinedGroupsLoadedRef.current = false;
        hydratedConvIdsRef.current.clear();
        hydratedGroupIdsRef.current.clear();
        initialHistorySettledRef.current = false;
        notifiedCallIdsRef.current.clear();
        const loadedReadMap = loadRoomLastReadMap(user.uid);
        roomLastReadRef.current = loadedReadMap;
        setRoomLastReadMap(loadedReadMap);
        setNotificationPrefs(loadNotificationPrefs(user.uid));
        setUnseenMissedCalls(getUnseenMissedCalls(user.uid));
        void testConnection();
      } else {
        clearDerivedKeyCache();
        clearDecryptedAttachmentCache();
        aesKeyCacheRef.current.clear();
        importedKeysRef.current.clear();
        seenLiveMsgIdsRef.current.clear();
        seenSwPushEventIdsRef.current.clear();
        convsLoadedRef.current = false;
        joinedGroupsLoadedRef.current = false;
        hydratedConvIdsRef.current.clear();
        hydratedGroupIdsRef.current.clear();
        fetchedPeerIdsRef.current.clear();
        initialHistorySettledRef.current = false;
        roomLastReadRef.current = {};
        notifiedCallIdsRef.current.clear();
        expiredCallAttemptedRef.current.clear();
        startupPermCheckedUidRef.current = null;
        autoGoldSyncedRef.current = false;
        deepLinkHandledRef.current = false;
        typingTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
        typingTimersRef.current.clear();
        setProfiles([]);
        setExtraPeers([]);
        setOwnProfile(null);
        setProfileLoaded(false);
        setPrivateLoaded(false);
        setFirestorePrivateSettings(null);
        setMyPrivateKey(null);
        setMyPublicKeyX(null);
        setSyncedIdentityRing([]);
        setConversations([]);
        setRawMessagesByConv({});
        setDecryptedMessages([]);
        setJoinedGroups([]);
        setPublicCommunities([]);
        setRawMessagesByGroup({});
        setDecryptedGroupMessages([]);
        setActiveGroupAesKey(null);
        setStatuses([]);
        setTransferOverrides({});
        setActiveConversationKey(null);
        setOnlineAccounts([]);
        setTypingByAccount({});
        setGroupTypingByGroup({});
        setRoomLastReadMap({});
        setUnseenMissedCalls([]);
        setCallerCalls([]);
        setCalleeCalls([]);
        setParticipantCalls([]);
        setSelectedPeerId('');
        setSelectedGroupId('');
        setSharedPeerPhone(null);
        setIsMyPhoneSharedWithPeer(false);
        setAdminOpen(false);
        void updatePwaAppBadge(0);
        realtimeClient.setAccount(null);
      }
    });
    return () => unsub();
  }, []);

  // Clear any legacy local-only guest demo session so guests always use real live Firebase accounts
  useEffect(() => {
    clearLocalGuestSession();
    return subscribeLocalGuestState(() => {
      setLocalGuestState(null);
    });
  }, []);

  // Hydrate identity keys for local guest workspace on mount / switch
  useEffect(() => {
    if (firebaseUser || !localGuestState?.profile?.uid) return;
    let cancelled = false;
    void loadAllLocalIdentityKeys(localGuestState.profile.uid).then((keys) => {
      if (cancelled) return;
      for (const entry of keys) {
        importedKeysRef.current.set(entry.x, entry.privateKey);
      }
      setSyncedIdentityRing(keys);
      if (keys[0]) {
        setMyPrivateKey((prev) => prev || keys[0].privateKey);
        setMyPublicKeyX((prev) => prev || keys[0].x);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [firebaseUser, localGuestState?.profile?.uid]);

  const isLocalGuest = !firebaseUser && Boolean(localGuestState);
  const privateSettings =
    firestorePrivateSettings ?? (isLocalGuest ? localGuestState?.privateSettings ?? null : null);

  useEffect(() => {
    if (privateSettings?.chatTheme && !localChatTheme) {
      const mapped = toAirHubThemeId(privateSettings.chatTheme);
      setLocalChatTheme(mapped);
    }
  }, [privateSettings?.chatTheme, localChatTheme]);

  // Ensure super admin (mahmudnil48@gmail.com) automatically receives the official Gold verified badge
  useEffect(() => {
    if (!firebaseUser || !ownProfile || !isSuperAdmin) return;
    if (ownProfile.verifiedBadge === 'gold' || autoGoldSyncedRef.current) return;
    autoGoldSyncedRef.current = true;
    void grantUserVerifiedBadge({
      targetUid: ownProfile.uid,
      adminUid: ownProfile.uid,
      tier: 'gold',
    }).catch(() => {
      autoGoldSyncedRef.current = false;
    });
  }, [firebaseUser?.uid, ownProfile?.uid, ownProfile?.verifiedBadge, isSuperAdmin]);

  // 2. Automatic multi-device E2EE keyring synchronization
  useEffect(() => {
    if (!firebaseUser) return;
    let mounted = true;
    const uid = firebaseUser.uid;

    const syncKeys = async () => {
      if (keySyncInFlightRef.current) return;
      keySyncInFlightRef.current = true;
      try {
        const localKeys = await loadAllLocalIdentityKeys(uid);
        if (!mounted) return;
        for (const entry of localKeys) {
          importedKeysRef.current.set(entry.x, entry.privateKey);
        }

        if (!profileLoaded || !privateLoaded || !ownProfile || !privateSettings) {
          if (localKeys.length > 0) {
            setSyncedIdentityRing(localKeys);
            if (!myPrivateKey) {
              const preferred =
                localKeys.find((k) => k.x === ownProfile?.publicKeyJwk?.x) || localKeys[0];
              setMyPrivateKey(preferred.privateKey);
              setMyPublicKeyX(preferred.x);
            }
          }
          return;
        }

        let effectivePrivate = privateSettings;
        if (!effectivePrivate.e2eeSyncedKey) {
          const serverPriv = await fetchServerPrivateSettings(uid);
          if (!mounted) return;
          if (serverPriv) {
            effectivePrivate = serverPriv;
          }
        }

        const mergedPrivHistory = dedupeSyncedPrivateKeys([
          ...(effectivePrivate.e2eeSyncedKey ? [effectivePrivate.e2eeSyncedKey] : []),
          ...(effectivePrivate.e2eeKeyHistory || []),
          ...localKeys.map((k) => k.syncedKeyJwk),
        ]);
        const mergedPubHistory = dedupePublicKeys([
          ...(effectivePrivate.e2eeSyncedKey
            ? [sanitizePublicKeyJwk(effectivePrivate.e2eeSyncedKey)]
            : []),
          ownProfile.publicKeyJwk,
          ...(ownProfile.publicKeyHistory || []),
          ...mergedPrivHistory.map((k) => sanitizePublicKeyJwk(k)),
        ]);

        const synced = effectivePrivate.e2eeSyncedKey;
        if (synced && synced.x && synced.y && synced.d) {
          const imported = await importSyncedPrivateKeyJwk(uid, synced, mergedPrivHistory);
          if (!mounted) return;
          const refreshedRing = await loadAllLocalIdentityKeys(uid);
          if (!mounted) return;
          for (const entry of refreshedRing) {
            importedKeysRef.current.set(entry.x, entry.privateKey);
          }
          importedKeysRef.current.set(imported.publicKeyJwk.x, imported.privateKey);
          setSyncedIdentityRing(refreshedRing);
          setMyPrivateKey(imported.privateKey);
          setMyPublicKeyX(imported.publicKeyJwk.x);

          const needsPublicSync =
            ownProfile.publicKeyJwk?.x !== imported.publicKeyJwk.x ||
            mergedPubHistory.length > (ownProfile.publicKeyHistory?.length || 0);
          const needsPrivateSync =
            mergedPrivHistory.length > (effectivePrivate.e2eeKeyHistory?.length || 0);

          if (needsPublicSync || needsPrivateSync) {
            await updateUserProfileDocs(uid, ownProfile, effectivePrivate, {
              publicKeyJwk: imported.publicKeyJwk,
              publicKeyHistory: mergedPubHistory,
              e2eeSyncedKey: imported.syncedKeyJwk,
              e2eeKeyHistory: mergedPrivHistory,
            });
          }
          return;
        }

        if (localKeys.length > 0) {
          const chosen =
            localKeys.find((k) => k.x === ownProfile.publicKeyJwk?.x) || localKeys[0];
          await importSyncedPrivateKeyJwk(uid, chosen.syncedKeyJwk, mergedPrivHistory);
          if (!mounted) return;
          const refreshedRing = await loadAllLocalIdentityKeys(uid);
          if (!mounted) return;
          setSyncedIdentityRing(refreshedRing);
          setMyPrivateKey(chosen.privateKey);
          setMyPublicKeyX(chosen.x);

          await updateUserProfileDocs(uid, ownProfile, effectivePrivate, {
            publicKeyJwk: chosen.publicKeyJwk,
            publicKeyHistory: mergedPubHistory,
            e2eeSyncedKey: chosen.syncedKeyJwk,
            e2eeKeyHistory: mergedPrivHistory,
          });
          return;
        }

        const generated = await generateAndStoreIdentityKeyPair(uid);
        if (!mounted) return;
        const refreshedRing = await loadAllLocalIdentityKeys(uid);
        if (!mounted) return;
        importedKeysRef.current.set(generated.publicKeyJwk.x, generated.privateKey);
        setSyncedIdentityRing(refreshedRing);
        setMyPrivateKey(generated.privateKey);
        setMyPublicKeyX(generated.publicKeyJwk.x);
        await updateUserProfileDocs(uid, ownProfile, effectivePrivate, {
          publicKeyJwk: generated.publicKeyJwk,
          publicKeyHistory: dedupePublicKeys([
            generated.publicKeyJwk,
            ...(ownProfile.publicKeyHistory || []),
          ]),
          e2eeSyncedKey: generated.syncedKeyJwk,
          e2eeKeyHistory: dedupeSyncedPrivateKeys([
            generated.syncedKeyJwk,
            ...(effectivePrivate.e2eeKeyHistory || []),
          ]),
        });
      } catch (err) {
        console.error('Key sync error:', err);
      } finally {
        keySyncInFlightRef.current = false;
      }
    };

    void syncKeys();
    return () => {
      mounted = false;
    };
  }, [
    firebaseUser?.uid,
    profileLoaded,
    privateLoaded,
    ownProfile?.publicKeyJwk?.x,
    ownProfile?.publicKeyHistory?.length,
    privateSettings?.e2eeSyncedKey?.x,
    privateSettings?.e2eeKeyHistory?.length,
  ]);

  // 3. Firestore Listeners (Users, Private Settings, Conversations, Groups/Communities, Statuses, Multi-Party Calls)
  useEffect(() => {
    if (!authReady || !firebaseUser) return;

    const uid = firebaseUser.uid;
    realtimeClient.connect(uid);

    const ownProfilePath = `users/${uid}`;
    const unsubOwnProfile = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        setOwnProfile(snap.exists() ? (snap.data() as UserPublicProfile) : null);
        setProfileLoaded(true);
      },
      (error) => {
        if (!auth.currentUser) return;
        handleFirestoreError(error, OperationType.GET, ownProfilePath);
      }
    );

    const usersQuery = query(
      collection(db, 'users'),
      where('availability', 'in', ['available', 'in-call', 'busy', 'away']),
      limit(50)
    );
    const unsubUsers = onSnapshot(
      usersQuery,
      (snap) => {
        setProfiles(snap.docs.map((d) => d.data() as UserPublicProfile));
      },
      (error) => {
        if (!auth.currentUser) return;
        handleFirestoreError(error, OperationType.LIST, 'users');
      }
    );

    const privatePath = `users/${uid}/private/settings`;
    const unsubPrivate = onSnapshot(
      doc(db, 'users', uid, 'private', 'settings'),
      (snap) => {
        setFirestorePrivateSettings(snap.exists() ? (snap.data() as UserPrivateAccount) : null);
        setPrivateLoaded(true);
      },
      (error) => {
        if (!auth.currentUser) return;
        handleFirestoreError(error, OperationType.GET, privatePath);
      }
    );

    const convQuery = query(
      collection(db, 'conversations'),
      where('participants', 'array-contains', uid)
    );
    const unsubConvs = onSnapshot(
      convQuery,
      (snap) => {
        setConversations(snap.docs.map((d) => d.data() as ConversationDoc));
        if (!convsLoadedRef.current) {
          convsLoadedRef.current = true;
          setHydrationTick((n) => n + 1);
        }
      },
      (error) => {
        if (!auth.currentUser) return;
        handleFirestoreError(error, OperationType.LIST, 'conversations');
      }
    );

    const joinedGroupsQuery = query(
      collection(db, 'groups'),
      where('memberIds', 'array-contains', uid)
    );
    const unsubJoinedGroups = onSnapshot(
      joinedGroupsQuery,
      (snap) => {
        setJoinedGroups(snap.docs.map((d) => d.data() as GroupDoc));
        if (!joinedGroupsLoadedRef.current) {
          joinedGroupsLoadedRef.current = true;
          setHydrationTick((n) => n + 1);
        }
      },
      (error) => {
        if (!auth.currentUser) return;
        handleFirestoreError(error, OperationType.LIST, 'groups');
      }
    );

    const publicGroupsQuery = query(
      collection(db, 'groups'),
      where('isPublic', '==', true),
      limit(50)
    );
    const unsubPublicGroups = onSnapshot(
      publicGroupsQuery,
      (snap) => {
        setPublicCommunities(snap.docs.map((d) => d.data() as GroupDoc));
      },
      (error) => {
        if (!auth.currentUser) return;
        handleFirestoreError(error, OperationType.LIST, 'groups');
      }
    );

    const statusesQuery = query(
      collection(db, 'statuses'),
      where('isPublic', '==', true),
      limit(50)
    );
    const unsubStatuses = onSnapshot(
      statusesQuery,
      (snap) => {
        setStatuses(snap.docs.map((d) => d.data() as StatusUpdateDoc));
      },
      (error) => {
        if (!auth.currentUser) return;
        handleFirestoreError(error, OperationType.LIST, 'statuses');
      }
    );

    const callerQuery = query(collection(db, 'calls'), where('callerId', '==', uid));
    const calleeQuery = query(collection(db, 'calls'), where('calleeId', '==', uid));
    const participantQuery = query(
      collection(db, 'calls'),
      where('participantIds', 'array-contains', uid)
    );

    const unsubCaller = onSnapshot(
      callerQuery,
      (snap) => setCallerCalls(snap.docs.map((d) => d.data() as CallSessionDoc)),
      (error) => {
        if (!auth.currentUser) return;
        handleFirestoreError(error, OperationType.LIST, 'calls');
      }
    );
    const unsubCallee = onSnapshot(
      calleeQuery,
      (snap) => setCalleeCalls(snap.docs.map((d) => d.data() as CallSessionDoc)),
      (error) => {
        if (!auth.currentUser) return;
        handleFirestoreError(error, OperationType.LIST, 'calls');
      }
    );
    const unsubParticipant = onSnapshot(
      participantQuery,
      (snap) => setParticipantCalls(snap.docs.map((d) => d.data() as CallSessionDoc)),
      (error) => {
        if (!auth.currentUser) return;
        handleFirestoreError(error, OperationType.LIST, 'calls');
      }
    );

    return () => {
      unsubOwnProfile();
      unsubUsers();
      unsubPrivate();
      unsubConvs();
      unsubJoinedGroups();
      unsubPublicGroups();
      unsubStatuses();
      unsubCaller();
      unsubCallee();
      unsubParticipant();
    };
  }, [authReady, firebaseUser?.uid]);

  // Handle ?u=handle, ?chatId=id, ?chat=uid, ?group=id, ?section=calls, ?callId=...(&action=answer|decline) deep links
  useEffect(() => {
    if (deepLinkHandledRef.current || !ownProfile) return;
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const target = params.get('u');
    const chatParam = params.get('chatId') || params.get('chat');
    const groupParam = params.get('group');
    const sectionParam = params.get('section');
    const callIdParam = params.get('callId');
    const actionParam = params.get('action');

    if (!target && !chatParam && !groupParam && !sectionParam && !callIdParam) {
      deepLinkHandledRef.current = true;
      return;
    }

    if (callIdParam) {
      deepLinkHandledRef.current = true;
      window.history.replaceState({}, '', window.location.pathname);
      void clearNotificationsByTag(`airhub-call-${callIdParam}`);
      if (actionParam === 'decline') {
        stopIncomingCallRing();
        stopOutgoingRingback();
        void declineCallById(callIdParam, ownProfile.uid).catch(() => {});
        setActiveSection('calls');
        return;
      }
      if (actionParam === 'answer') {
        void handleRequestCallAccept(callIdParam);
        return;
      }

      // Launched straight into call from Android TWA or notification tap
      setSelectedPeerId('');
      setSelectedGroupId('');
      setActiveSection('calls');
      void (async () => {
        try {
          const snap = await getDocFromServer(doc(db, 'calls', callIdParam)).catch(() =>
            getDoc(doc(db, 'calls', callIdParam))
          );
          if (!snap.exists()) {
            toast.info('This call invitation is no longer available');
            return;
          }
          const callDoc = snap.data() as CallSessionDoc;
          setParticipantCalls((prev) => {
            const byId = new Map<string, CallSessionDoc>();
            for (const c of prev) byId.set(c.id, c);
            byId.set(callDoc.id, callDoc);
            return Array.from(byId.values());
          });
          if (callDoc.status === 'ended' || isCallSessionExpired(callDoc)) {
            toast.info('This call has already ended');
          }
        } catch {
          // Listener state will still hydrate if available
        }
      })();
      return;
    }

    if (sectionParam === 'calls') {
      deepLinkHandledRef.current = true;
      setSelectedPeerId('');
      setSelectedGroupId('');
      setActiveSection('calls');
      markMissedCallsSeen(ownProfile.uid);
      setUnseenMissedCalls([]);
      window.history.replaceState({}, '', window.location.pathname);
      return;
    }

    if (groupParam) {
      deepLinkHandledRef.current = true;
      setSelectedPeerId('');
      setSelectedGroupId(groupParam);
      setActiveSection('chats');
      window.history.replaceState({}, '', window.location.pathname);
      return;
    }

    if (chatParam) {
      deepLinkHandledRef.current = true;
      const isKnownGroup =
        chatParam.startsWith('grp_') ||
        joinedGroups.some((g) => g.id === chatParam) ||
        publicCommunities.some((g) => g.id === chatParam);
      if (isKnownGroup) {
        setSelectedPeerId('');
        setSelectedGroupId(chatParam);
      } else if (chatParam.includes('__')) {
        const parts = chatParam.split('__').filter(Boolean);
        const peerUid = parts.find((uid) => uid !== ownProfile.uid) || parts[0] || chatParam;
        setSelectedGroupId('');
        setSelectedPeerId(peerUid);
      } else {
        setSelectedGroupId('');
        setSelectedPeerId(chatParam);
      }
      setActiveSection('chats');
      window.history.replaceState({}, '', window.location.pathname);
      return;
    }

    if (!target || profiles.length === 0) return;
    const clean = target.replace(/^@/, '').toLowerCase();
    const match = profiles.find(
      (p) =>
        p.uid !== ownProfile.uid &&
        (p.handle.replace(/^@/, '').toLowerCase() === clean || p.uid.toLowerCase() === clean)
    );
    if (match) {
      deepLinkHandledRef.current = true;
      setSelectedGroupId('');
      setSelectedPeerId(match.uid);
      setActiveSection('chats');
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [ownProfile, profiles, joinedGroups, publicCommunities]);

  // 4A. Attach per-conversation encrypted 1:1 message listeners
  const conversationIdsKey = useMemo(
    () => conversations.map((c) => c.id).sort().join(','),
    [conversations]
  );

  useEffect(() => {
    if (!authReady || !firebaseUser || !conversationIdsKey) return;
    const uid = firebaseUser.uid;
    const ids = conversationIdsKey.split(',').filter(Boolean);
    const unsubs: Array<() => void> = [];

    for (const convId of ids) {
      const path = `conversations/${convId}/messages`;
      let sentDocs: EncryptedMessageDoc[] = [];
      let receivedDocs: EncryptedMessageDoc[] = [];
      let sentReady = false;
      let recvReady = false;

      const mergeAndSet = () => {
        const byId = new Map<string, EncryptedMessageDoc>();
        for (const d of sentDocs) byId.set(d.id, d);
        for (const d of receivedDocs) byId.set(d.id, d);
        setRawMessagesByConv((prev) => ({
          ...prev,
          [convId]: Array.from(byId.values()),
        }));
        if (sentReady && recvReady && !hydratedConvIdsRef.current.has(convId)) {
          hydratedConvIdsRef.current.add(convId);
          setHydrationTick((n) => n + 1);
        }
      };

      const sentQuery = query(
        collection(db, 'conversations', convId, 'messages'),
        where('senderId', '==', uid)
      );
      const receivedQuery = query(
        collection(db, 'conversations', convId, 'messages'),
        where('recipientId', '==', uid)
      );

      unsubs.push(
        onSnapshot(
          sentQuery,
          (snap) => {
            sentDocs = snap.docs.map((d) => d.data() as EncryptedMessageDoc);
            sentReady = true;
            mergeAndSet();
          },
          (error) => {
            if (!auth.currentUser) return;
            const code = (error as { code?: string })?.code;
            if (code === 'permission-denied') {
              hydratedConvIdsRef.current.add(convId);
              return;
            }
            handleFirestoreError(error, OperationType.LIST, path);
          }
        )
      );

      unsubs.push(
        onSnapshot(
          receivedQuery,
          (snap) => {
            receivedDocs = snap.docs.map((d) => d.data() as EncryptedMessageDoc);
            recvReady = true;
            mergeAndSet();
          },
          (error) => {
            if (!auth.currentUser) return;
            const code = (error as { code?: string })?.code;
            if (code === 'permission-denied') {
              hydratedConvIdsRef.current.add(convId);
              return;
            }
            handleFirestoreError(error, OperationType.LIST, path);
          }
        )
      );
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, firebaseUser?.uid, conversationIdsKey]);

  // 4B. Attach per-group encrypted message listeners for joined groups
  const joinedGroupIdsKey = useMemo(
    () => joinedGroups.map((g) => g.id).sort().join(','),
    [joinedGroups]
  );

  useEffect(() => {
    if (!authReady || !firebaseUser || !joinedGroupIdsKey) return;
    const ids = joinedGroupIdsKey.split(',').filter(Boolean);
    const unsubs: Array<() => void> = [];

    for (const grpId of ids) {
      const path = `groups/${grpId}/messages`;
      unsubs.push(
        onSnapshot(
          collection(db, 'groups', grpId, 'messages'),
          (snap) => {
            const docs = snap.docs.map((d) => d.data() as GroupMessageDoc);
            setRawMessagesByGroup((prev) => ({
              ...prev,
              [grpId]: docs,
            }));
            if (!hydratedGroupIdsRef.current.has(grpId)) {
              hydratedGroupIdsRef.current.add(grpId);
              setHydrationTick((n) => n + 1);
            }
          },
          (error) => {
            if (!auth.currentUser) return;
            const code = (error as { code?: string })?.code;
            if (code === 'permission-denied') {
              hydratedGroupIdsRef.current.add(grpId);
              setRawMessagesByGroup((prev) => {
                if (!(grpId in prev)) return prev;
                const next = { ...prev };
                delete next[grpId];
                return next;
              });
              return;
            }
            handleFirestoreError(error, OperationType.LIST, path);
          }
        )
      );
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, firebaseUser?.uid, joinedGroupIdsKey]);

  // 5. WebSocket realtime events
  useEffect(() => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;

    const unsub = realtimeClient.subscribe((event, payload) => {
      if (event === 'presence:update') {
        const p = payload as { onlineAccounts: string[] };
        setOnlineAccounts(p.onlineAccounts || []);
      } else if (event === 'typing:state') {
        const p = payload as {
          accountId: string;
          targetId: string | null;
          groupId?: string;
          activity?: 'typing' | 'recording';
        };
        const activity: 'typing' | 'recording' =
          p.activity === 'recording' ? 'recording' : 'typing';
        if (p.groupId) {
          setGroupTypingByGroup((prev) => {
            const nextGroup = { ...(prev[p.groupId!] || {}) };
            if (p.targetId) {
              const senderProf = profiles.find((u) => u.uid === p.accountId);
              nextGroup[p.accountId] = {
                name: senderProf?.displayName?.split(' ')[0] || 'Someone',
                until: Date.now() + 4200,
                activity,
              };
            } else {
              delete nextGroup[p.accountId];
            }
            return { ...prev, [p.groupId!]: nextGroup };
          });
          return;
        }

        const existingTimer = typingTimersRef.current.get(p.accountId);
        if (existingTimer) {
          window.clearTimeout(existingTimer);
          typingTimersRef.current.delete(p.accountId);
        }
        setTypingByAccount((prev) => ({
          ...prev,
          [p.accountId]: p.targetId ? { targetId: p.targetId, activity } : null,
        }));
        if (p.targetId) {
          const timeoutId = window.setTimeout(() => {
            typingTimersRef.current.delete(p.accountId);
            setTypingByAccount((prev) => ({ ...prev, [p.accountId]: null }));
          }, 4500);
          typingTimersRef.current.set(p.accountId, timeoutId);
        }
      } else if (event === 'attachment:started') {
        const p = payload as {
          attachmentId: string;
          messageId: string;
          conversationId: string;
          senderId: string;
          recipientId?: string;
          fileName: string;
          mimeType: string;
          totalBytes: number;
          progress: number;
          createdAtMs: number;
        };
        setTransferOverrides((prev) => ({
          ...prev,
          [p.messageId]: {
            messageId: p.messageId,
            attachmentId: p.attachmentId,
            conversationId: p.conversationId,
            senderId: p.senderId,
            recipientId: p.recipientId || '',
            fileName: p.fileName,
            mimeType: p.mimeType,
            totalBytes: p.totalBytes,
            bytesTransferred: 0,
            progress: p.progress || 1,
            speedBps: 0,
            status: 'uploading',
            createdAtMs: p.createdAtMs || Date.now(),
          },
        }));
      } else if (event === 'attachment:progress') {
        const p = payload as {
          messageId: string;
          bytesTransferred: number;
          progress: number;
          speedBps: number;
        };
        setTransferOverrides((prev) => {
          const curr = prev[p.messageId];
          if (!curr || curr.status !== 'uploading') return prev;
          return {
            ...prev,
            [p.messageId]: {
              ...curr,
              bytesTransferred: Math.max(curr.bytesTransferred, p.bytesTransferred),
              progress: Math.max(curr.progress, p.progress),
              speedBps: p.speedBps,
            },
          };
        });
      } else if (event === 'attachment:complete') {
        const p = payload as {
          attachmentId?: string;
          messageId: string;
          fileUrl: string;
          attachmentIv?: string;
          totalBytes: number;
        };
        setTransferOverrides((prev) => {
          const curr = prev[p.messageId];
          if (!curr) return prev;
          return {
            ...prev,
            [p.messageId]: {
              ...curr,
              attachmentId: p.attachmentId || curr.attachmentId,
              bytesTransferred: p.totalBytes,
              progress: 100,
              status: 'complete',
              fileUrl: p.fileUrl,
              attachmentIv: p.attachmentIv || curr.attachmentIv,
            },
          };
        });
      } else if (event === 'attachment:error') {
        const p = payload as { messageId: string; errorMessage: string };
        setTransferOverrides((prev) => {
          const curr = prev[p.messageId];
          if (!curr) return prev;
          if (p.errorMessage === 'Transfer cancelled') {
            const next = { ...prev };
            delete next[p.messageId];
            return next;
          }
          return {
            ...prev,
            [p.messageId]: {
              ...curr,
              status: 'error',
              errorMessage: p.errorMessage,
            },
          };
        });
      } else if (event === 'ws:reconnected') {
        void syncMissedStateFromServer(uid).then(({ calls }) => {
          if (calls.length > 0) {
            setParticipantCalls((prev) => {
              const map = new Map<string, CallSessionDoc>();
              for (const c of prev) map.set(c.id, c);
              for (const c of calls) map.set(c.id, c);
              return Array.from(map.values());
            });
          }
        });
        if (firebaseUser) {
          void syncPushSubscription({ user: firebaseUser });
        }
      }
    });

    return () => {
      unsub();
      typingTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
      typingTimersRef.current.clear();
      if (uid) {
        realtimeClient.send('typing:state', { targetId: null });
      }
    };
  }, [firebaseUser?.uid, profiles]);

  // 5B. Sync FCM + Web Push subscriptions whenever authenticated user grants notifications or returns to foreground
  useEffect(() => {
    if (!firebaseUser) return;
    const runSync = () => {
      if (getNotificationPermissionState() !== 'granted') return;
      void syncPushSubscription({
        user: firebaseUser,
        onForegroundPush: (incoming) => {
          if (incoming.eventId) {
            seenSwPushEventIdsRef.current.add(incoming.eventId);
          }
          if (
            incoming.eventType === 'call:cancelled' ||
            incoming.eventType === 'call:ended' ||
            incoming.eventType === 'call:expired'
          ) {
            stopIncomingCallRing();
            stopOutgoingRingback();
            releaseWakeLock('alert:call');
            if (incoming.callId) {
              void clearNotificationsByTag(`airhub-call-${incoming.callId}`);
            }
          } else if (incoming.kind === 'call' && incoming.eventType === 'call:ringing') {
            void syncMissedStateFromServer(firebaseUser.uid).then(({ calls }) => {
              if (calls.length > 0) {
                setParticipantCalls((prev) => {
                  const map = new Map<string, CallSessionDoc>();
                  for (const c of prev) map.set(c.id, c);
                  for (const c of calls) map.set(c.id, c);
                  return Array.from(map.values());
                });
              }
            });
          }
        },
      });
    };

    runSync();
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        runSync();
      }
    };
    document.addEventListener('visibilitychange', onFocusOrVisible);
    window.addEventListener('focus', onFocusOrVisible);
    return () => {
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      window.removeEventListener('focus', onFocusOrVisible);
    };
  }, [firebaseUser?.uid]);

  const currentUser = useMemo(
    () =>
      ownProfile ||
      (firebaseUser ? profiles.find((p) => p.uid === firebaseUser.uid) || null : null) ||
      (isLocalGuest ? localGuestState?.profile || null : null),
    [ownProfile, profiles, firebaseUser, isLocalGuest, localGuestState?.profile]
  );

  const effectiveConversations = useMemo(
    () => (isLocalGuest && localGuestState ? localGuestState.conversations : conversations),
    [isLocalGuest, localGuestState, conversations]
  );

  const effectiveJoinedGroups = useMemo(
    () => (isLocalGuest && localGuestState ? localGuestState.groups : joinedGroups),
    [isLocalGuest, localGuestState, joinedGroups]
  );

  const effectivePublicCommunities = useMemo(
    () =>
      isLocalGuest && localGuestState
        ? localGuestState.groups.filter((g) => g.isPublic)
        : publicCommunities,
    [isLocalGuest, localGuestState, publicCommunities]
  );

  const effectiveStatuses = useMemo(
    () => (isLocalGuest && localGuestState ? localGuestState.statuses : statuses),
    [isLocalGuest, localGuestState, statuses]
  );

  const mergedProfiles = useMemo(() => {
    const byUid = new Map<string, UserPublicProfile>();
    for (const p of profiles) byUid.set(p.uid, p);
    for (const p of extraPeers) {
      if (!byUid.has(p.uid)) byUid.set(p.uid, p);
    }
    if (isLocalGuest && localGuestState) {
      byUid.set(localGuestState.conciergeProfile.uid, localGuestState.conciergeProfile);
      byUid.set(localGuestState.profile.uid, localGuestState.profile);
    }
    if (ownProfile) byUid.set(ownProfile.uid, ownProfile);
    return Array.from(byUid.values());
  }, [ownProfile, profiles, extraPeers, isLocalGuest, localGuestState]);

  const contacts = useMemo(
    () => mergedProfiles.filter((p) => p.uid !== currentUser?.uid),
    [mergedProfiles, currentUser?.uid]
  );

  const allGroups = useMemo(() => {
    const byId = new Map<string, GroupDoc>();
    for (const g of effectivePublicCommunities) byId.set(g.id, g);
    for (const g of effectiveJoinedGroups) byId.set(g.id, g);
    return Array.from(byId.values());
  }, [effectiveJoinedGroups, effectivePublicCommunities]);

  const activePeer = useMemo(() => {
    if (!selectedPeerId || selectedGroupId) return null;
    return contacts.find((c) => c.uid === selectedPeerId) || null;
  }, [contacts, selectedPeerId, selectedGroupId]);

  const activeGroup = useMemo(() => {
    if (!selectedGroupId) return null;
    return allGroups.find((g) => g.id === selectedGroupId) || null;
  }, [allGroups, selectedGroupId]);

  const activeConversation = useMemo(() => {
    if (!currentUser || !activePeer) return undefined;
    const convId = makeConversationId(currentUser.uid, activePeer.uid);
    return effectiveConversations.find((c) => c.id === convId);
  }, [effectiveConversations, currentUser, activePeer]);

  // Listen to per-contact phone visibility grants for the active peer (Firebase users only)
  useEffect(() => {
    if (!firebaseUser || !currentUser || !activePeer) {
      setSharedPeerPhone(null);
      setIsMyPhoneSharedWithPeer(false);
      return;
    }

    const unsubPeerShare = onSnapshot(
      doc(db, 'users', activePeer.uid, 'sharedPhones', currentUser.uid),
      (snap) => {
        setSharedPeerPhone(snap.exists() ? String(snap.data()?.phoneNumber || '') || null : null);
      },
      () => {
        setSharedPeerPhone(null);
      }
    );

    const unsubMyShare = onSnapshot(
      doc(db, 'users', currentUser.uid, 'sharedPhones', activePeer.uid),
      (snap) => {
        setIsMyPhoneSharedWithPeer(snap.exists());
      },
      () => {
        setIsMyPhoneSharedWithPeer(false);
      }
    );

    return () => {
      unsubPeerShare();
      unsubMyShare();
    };
  }, [firebaseUser, currentUser?.uid, activePeer?.uid]);

  const activeStatusAuthorIds = useMemo(() => {
    const now = Date.now();
    return Array.from(
      new Set(effectiveStatuses.filter((s) => s.expiresAtMs > now).map((s) => s.authorId))
    );
  }, [effectiveStatuses]);

  // 6A. Client-side Multi-Key E2EE Decryption (1:1 messages)
  useEffect(() => {
    if (!currentUser) return;
    let cancelled = false;

    const runDecrypt = async () => {
      const candidateMyMap = new Map<string, CryptoKey>();
      const activeMyX = myPublicKeyX || currentUser.publicKeyJwk?.x || 'active';
      if (myPrivateKey) {
        candidateMyMap.set(activeMyX, myPrivateKey);
      }
      for (const entry of syncedIdentityRing) {
        if (!candidateMyMap.has(entry.x)) {
          candidateMyMap.set(entry.x, entry.privateKey);
        }
      }

      const serverCandidates = dedupeSyncedPrivateKeys([
        ...(privateSettings?.e2eeSyncedKey ? [privateSettings.e2eeSyncedKey] : []),
        ...(privateSettings?.e2eeKeyHistory || []),
      ]);
      for (const jwk of serverCandidates) {
        if (!candidateMyMap.has(jwk.x)) {
          let cachedPriv = importedKeysRef.current.get(jwk.x);
          if (!cachedPriv) {
            try {
              cachedPriv = await importPrivateCryptoKey(jwk);
              importedKeysRef.current.set(jwk.x, cachedPriv);
            } catch {
              // ignore malformed jwk
            }
          }
          if (cachedPriv) {
            candidateMyMap.set(jwk.x, cachedPriv);
          }
        }
      }

      const candidateMyKeys = Array.from(candidateMyMap.entries()).map(([x, privateKey]) => ({
        x,
        privateKey,
      }));

      const allRaw: EncryptedMessageDoc[] = Object.values(rawMessagesByConv).flat();
      const seenIds = new Set<string>();
      const out: DecryptedMessage[] = [];

      for (const raw of allRaw) {
        seenIds.add(raw.id);
        const peerUid = raw.senderId === currentUser.uid ? raw.recipientId : raw.senderId;
        const peerProfile = mergedProfiles.find((p) => p.uid === peerUid);
        const peerPubs = peerProfile
          ? dedupePublicKeys([
              peerProfile.publicKeyJwk,
              ...(peerProfile.publicKeyHistory || []),
            ])
          : [];

        const hintMyX =
          raw.senderId === currentUser.uid ? raw.senderKeyX : raw.recipientKeyX;
        const hintPeerX =
          raw.senderId === currentUser.uid ? raw.recipientKeyX : raw.senderKeyX;

        const orderedPairs: Array<{
          my: { x: string; privateKey: CryptoKey };
          peer: (typeof peerPubs)[number];
        }> = [];
        const seenPairTags = new Set<string>();

        const pushPair = (
          myEntry: { x: string; privateKey: CryptoKey } | undefined,
          peerEntry: (typeof peerPubs)[number] | undefined
        ) => {
          if (!myEntry || !peerEntry) return;
          const tag = `${myEntry.x}:${peerEntry.x}`;
          if (seenPairTags.has(tag)) return;
          seenPairTags.add(tag);
          orderedPairs.push({ my: myEntry, peer: peerEntry });
        };

        if (hintMyX && hintPeerX) {
          pushPair(
            candidateMyKeys.find((k) => k.x === hintMyX),
            peerPubs.find((p) => p.x === hintPeerX)
          );
        }
        if (peerProfile?.publicKeyJwk) {
          pushPair(
            candidateMyKeys.find((k) => k.x === activeMyX) || candidateMyKeys[0],
            peerProfile.publicKeyJwk
          );
        }
        for (const myEntry of candidateMyKeys) {
          for (const peerEntry of peerPubs) {
            pushPair(myEntry, peerEntry);
          }
        }

        let plainText = '';
        let decryptionError = false;
        let winningAesKey: CryptoKey | undefined;
        let winningKeyTag: string | undefined;

        if (raw.ciphertext && raw.iv) {
          if (orderedPairs.length === 0) {
            plainText = 'Encrypted message';
            decryptionError = true;
          } else {
            let decrypted = false;
            for (const pair of orderedPairs) {
              const pairTag = `${pair.my.x}:${pair.peer.x}`;
              const cacheSlot = `${raw.conversationId}:${pairTag}`;
              let aesKey = aesKeyCacheRef.current.get(cacheSlot);
              if (!aesKey) {
                try {
                  aesKey = await deriveConversationAesKey(
                    pair.my.privateKey,
                    pair.peer,
                    cacheSlot
                  );
                  aesKeyCacheRef.current.set(cacheSlot, aesKey);
                } catch {
                  continue;
                }
              }
              try {
                plainText = await decryptText(aesKey, raw.ciphertext, raw.iv);
                winningAesKey = aesKey;
                winningKeyTag = pairTag;
                decrypted = true;
                break;
              } catch {
                // try next candidate pair
              }
            }
            if (!decrypted) {
              plainText = 'Encrypted message (key mismatch)';
              decryptionError = true;
            }
          }
        } else if (orderedPairs[0]) {
          const pair = orderedPairs[0];
          const pairTag = `${pair.my.x}:${pair.peer.x}`;
          const cacheSlot = `${raw.conversationId}:${pairTag}`;
          let aesKey = aesKeyCacheRef.current.get(cacheSlot);
          if (!aesKey) {
            try {
              aesKey = await deriveConversationAesKey(
                pair.my.privateKey,
                pair.peer,
                cacheSlot
              );
              aesKeyCacheRef.current.set(cacheSlot, aesKey);
            } catch {
              // ignore
            }
          }
          if (aesKey) {
            winningAesKey = aesKey;
            winningKeyTag = pairTag;
          }
        }

        const override = transferOverrides[raw.id];
        const createdAtMs = raw.createdAt?.toMillis?.() ?? override?.createdAtMs ?? Date.now();
        const effectiveIv = raw.attachmentIv || override?.attachmentIv;
        const isCompletedTransfer =
          raw.attachmentStatus === 'complete' || override?.status === 'complete';
        const isErrorTransfer =
          raw.attachmentStatus === 'error' || override?.status === 'error';

        const attachmentStatus: 'uploading' | 'complete' | 'error' = isErrorTransfer
          ? 'error'
          : isCompletedTransfer && effectiveIv
          ? 'complete'
          : 'uploading';

        const attachment = raw.attachmentId
          ? {
              id: raw.attachmentId,
              fileName: raw.attachmentName || 'Attachment',
              mimeType: raw.attachmentMime || 'application/octet-stream',
              totalBytes: raw.attachmentSize || 0,
              bytesTransferred:
                attachmentStatus === 'complete'
                  ? raw.attachmentSize || 0
                  : override
                  ? override.bytesTransferred
                  : 0,
              progress:
                attachmentStatus === 'complete'
                  ? 100
                  : override
                  ? Math.min(99, override.progress)
                  : isCompletedTransfer
                  ? 99
                  : 1,
              status: attachmentStatus,
              fileUrl: raw.attachmentUrl || override?.fileUrl,
              attachmentIv: effectiveIv,
              speedBps: override?.speedBps,
              errorMessage: override?.errorMessage,
            }
          : undefined;

        const decoded = !decryptionError
          ? decodeEncryptedEnvelope(plainText)
          : { text: plainText, replyTo: undefined };

        out.push({
          id: raw.id,
          conversationId: raw.conversationId,
          senderId: raw.senderId,
          recipientId: raw.recipientId,
          text: decoded.text,
          replyTo: decoded.replyTo,
          reactions: raw.reactions,
          editedAtMs: raw.editedAtMs,
          forwardedFrom: raw.forwardedFrom,
          encrypted: true,
          decryptionError,
          decryptionAesKey: winningAesKey,
          decryptionKeyTag: winningKeyTag,
          createdAtMs,
          attachment,
        });
      }

      for (const ov of Object.values(transferOverrides)) {
        if (!seenIds.has(ov.messageId) && !ov.messageId.startsWith('gmsg_')) {
          const ovStatus: 'uploading' | 'complete' | 'error' =
            ov.status === 'error'
              ? 'error'
              : ov.status === 'complete' && ov.attachmentIv
              ? 'complete'
              : 'uploading';
          out.push({
            id: ov.messageId,
            conversationId: ov.conversationId,
            senderId: ov.senderId,
            recipientId: ov.recipientId,
            text: '',
            encrypted: true,
            createdAtMs: ov.createdAtMs,
            attachment: {
              id: ov.attachmentId || ov.messageId,
              fileName: ov.fileName,
              mimeType: ov.mimeType,
              totalBytes: ov.totalBytes,
              bytesTransferred: ov.bytesTransferred,
              progress: ovStatus === 'complete' ? 100 : Math.min(99, ov.progress),
              status: ovStatus,
              fileUrl: ov.fileUrl,
              attachmentIv: ov.attachmentIv,
              speedBps: ov.speedBps,
              errorMessage: ov.errorMessage,
            },
          });
        }
      }

      out.sort((a, b) => a.createdAtMs - b.createdAtMs);
      if (!cancelled) {
        setDecryptedMessages(out);
      }
    };

    void runDecrypt();
    return () => {
      cancelled = true;
    };
  }, [
    rawMessagesByConv,
    transferOverrides,
    mergedProfiles,
    currentUser,
    myPrivateKey,
    myPublicKeyX,
    syncedIdentityRing,
    privateSettings?.e2eeSyncedKey?.x,
    privateSettings?.e2eeKeyHistory?.length,
  ]);

  // 6B. Group & Community E2EE Decryption
  useEffect(() => {
    let cancelled = false;

    const runGroupDecrypt = async () => {
      const out: DecryptedGroupMessage[] = [];
      const seenIds = new Set<string>();

      for (const grp of joinedGroups) {
        const rawList = rawMessagesByGroup[grp.id] || [];
        let aesKey: CryptoKey | null = null;
        try {
          aesKey = await importGroupSymmetricAesKey(grp.groupKey);
        } catch {
          aesKey = null;
        }

        for (const raw of rawList) {
          seenIds.add(raw.id);
          let plainText = '';
          let decryptionError = false;
          if (raw.ciphertext && raw.iv) {
            if (!aesKey) {
              plainText = 'Encrypted group message';
              decryptionError = true;
            } else {
              try {
                plainText = await decryptText(aesKey, raw.ciphertext, raw.iv);
              } catch {
                plainText = 'Encrypted group message';
                decryptionError = true;
              }
            }
          }

          const override = transferOverrides[raw.id];
          const createdAtMs = raw.createdAt?.toMillis?.() ?? override?.createdAtMs ?? Date.now();
          const effectiveIv = raw.attachmentIv || override?.attachmentIv;
          const isCompletedTransfer =
            raw.attachmentStatus === 'complete' || override?.status === 'complete';
          const isErrorTransfer =
            raw.attachmentStatus === 'error' || override?.status === 'error';

          const attachmentStatus: 'uploading' | 'complete' | 'error' = isErrorTransfer
            ? 'error'
            : isCompletedTransfer && effectiveIv
            ? 'complete'
            : 'uploading';

          const attachment = raw.attachmentId
            ? {
                id: raw.attachmentId,
                fileName: raw.attachmentName || 'Attachment',
                mimeType: raw.attachmentMime || 'application/octet-stream',
                totalBytes: raw.attachmentSize || 0,
                bytesTransferred:
                  attachmentStatus === 'complete'
                    ? raw.attachmentSize || 0
                    : override
                    ? override.bytesTransferred
                    : 0,
                progress:
                  attachmentStatus === 'complete'
                    ? 100
                    : override
                    ? Math.min(99, override.progress)
                    : isCompletedTransfer
                    ? 99
                    : 1,
                status: attachmentStatus,
                fileUrl: raw.attachmentUrl || override?.fileUrl,
                attachmentIv: effectiveIv,
                speedBps: override?.speedBps,
                errorMessage: override?.errorMessage,
              }
            : undefined;

          const decoded = !decryptionError
            ? decodeEncryptedEnvelope(plainText)
            : { text: plainText, replyTo: undefined };

          out.push({
            id: raw.id,
            groupId: raw.groupId,
            senderId: raw.senderId,
            senderName: raw.senderName,
            senderAvatarUrl: raw.senderAvatarUrl,
            senderBadge: raw.senderBadge,
            text: decoded.text,
            replyTo: decoded.replyTo,
            reactions: raw.reactions,
            editedAtMs: raw.editedAtMs,
            forwardedFrom: raw.forwardedFrom,
            encrypted: true,
            decryptionError,
            createdAtMs,
            attachment,
          });
        }
      }

      for (const ov of Object.values(transferOverrides)) {
        if (!seenIds.has(ov.messageId) && ov.messageId.startsWith('gmsg_')) {
          const senderProf = mergedProfiles.find((u) => u.uid === ov.senderId);
          const ovStatus: 'uploading' | 'complete' | 'error' =
            ov.status === 'error'
              ? 'error'
              : ov.status === 'complete' && ov.attachmentIv
              ? 'complete'
              : 'uploading';
          out.push({
            id: ov.messageId,
            groupId: ov.conversationId,
            senderId: ov.senderId,
            senderName: senderProf?.displayName || 'Member',
            senderAvatarUrl: senderProf?.avatarUrl,
            senderBadge: senderProf?.verifiedBadge,
            text: '',
            encrypted: true,
            createdAtMs: ov.createdAtMs,
            attachment: {
              id: ov.attachmentId || ov.messageId,
              fileName: ov.fileName,
              mimeType: ov.mimeType,
              totalBytes: ov.totalBytes,
              bytesTransferred: ov.bytesTransferred,
              progress: ovStatus === 'complete' ? 100 : Math.min(99, ov.progress),
              status: ovStatus,
              fileUrl: ov.fileUrl,
              attachmentIv: ov.attachmentIv,
              speedBps: ov.speedBps,
              errorMessage: ov.errorMessage,
            },
          });
        }
      }

      out.sort((a, b) => a.createdAtMs - b.createdAtMs);
      if (!cancelled) {
        setDecryptedGroupMessages(out);
      }
    };

    void runGroupDecrypt();
    return () => {
      cancelled = true;
    };
  }, [joinedGroups, rawMessagesByGroup, transferOverrides, mergedProfiles]);

  // Proactively derive active 1:1 conversation AES key
  useEffect(() => {
    if (!currentUser || !activePeer || !myPrivateKey || !activePeer.publicKeyJwk) {
      setActiveConversationKey(null);
      return;
    }
    const convId = makeConversationId(currentUser.uid, activePeer.uid);
    const myTag = myPublicKeyX || currentUser.publicKeyJwk?.x || 'active';
    const cacheSlot = `${convId}:${myTag}:${activePeer.publicKeyJwk.x}`;
    const existing = aesKeyCacheRef.current.get(cacheSlot);
    if (existing) {
      setActiveConversationKey(existing);
      return;
    }

    let cancelled = false;
    void deriveConversationAesKey(myPrivateKey, activePeer.publicKeyJwk, cacheSlot)
      .then((key) => {
        aesKeyCacheRef.current.set(cacheSlot, key);
        if (!cancelled) setActiveConversationKey(key);
      })
      .catch(() => {
        if (!cancelled) setActiveConversationKey(null);
      });

    return () => {
      cancelled = true;
    };
  }, [
    currentUser?.uid,
    currentUser?.publicKeyJwk?.x,
    activePeer?.uid,
    activePeer?.publicKeyJwk?.x,
    myPrivateKey,
    myPublicKeyX,
  ]);

  // Proactively import active group AES key
  useEffect(() => {
    if (!activeGroup?.groupKey) {
      setActiveGroupAesKey(null);
      return;
    }
    let cancelled = false;
    void importGroupSymmetricAesKey(activeGroup.groupKey)
      .then((key) => {
        if (!cancelled) setActiveGroupAesKey(key);
      })
      .catch(() => {
        if (!cancelled) setActiveGroupAesKey(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeGroup?.id, activeGroup?.groupKey]);

  const allCallHistory = useMemo(
    () => [...callerCalls, ...calleeCalls, ...participantCalls],
    [callerCalls, calleeCalls, participantCalls]
  );

  // Hydrate peer profiles referenced in conversations or calls that fall outside the initial 50-user directory window
  useEffect(() => {
    if (!firebaseUser) return;
    const knownUids = new Set<string>([
      firebaseUser.uid,
      ...profiles.map((p) => p.uid),
      ...extraPeers.map((p) => p.uid),
    ]);
    const needed = new Set<string>();
    for (const conv of conversations) {
      for (const pid of conv.participants || []) {
        if (pid && !knownUids.has(pid) && !fetchedPeerIdsRef.current.has(pid)) {
          needed.add(pid);
        }
      }
    }
    for (const call of allCallHistory) {
      for (const pid of [call.callerId, call.calleeId, ...(call.participantIds || [])]) {
        if (pid && !knownUids.has(pid) && !fetchedPeerIdsRef.current.has(pid)) {
          needed.add(pid);
        }
      }
    }
    if (needed.size === 0) return;
    const batch = Array.from(needed).slice(0, 30);
    for (const pid of batch) fetchedPeerIdsRef.current.add(pid);
    let cancelled = false;
    void fetchUsersByIds(batch).then((loaded) => {
      if (cancelled || loaded.length === 0) return;
      setExtraPeers((prev) => {
        const byUid = new Map<string, UserPublicProfile>();
        for (const p of prev) byUid.set(p.uid, p);
        for (const p of loaded) byUid.set(p.uid, p);
        return Array.from(byUid.values());
      });
    });
    return () => {
      cancelled = true;
    };
  }, [firebaseUser?.uid, profiles, extraPeers, conversations, allCallHistory]);

  const activeCall = useMemo(() => {
    const byId = new Map<string, CallSessionDoc>();
    const now = Date.now();
    for (const c of allCallHistory) {
      if (c.status !== 'ended' && !isCallSessionExpired(c, now)) {
        byId.set(c.id, c);
      }
    }
    return (
      Array.from(byId.values()).sort(
        (a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)
      )[0] || null
    );
  }, [allCallHistory]);

  // Immediately terminate audio/notifications and expire stale ringing invitations after timeout
  useEffect(() => {
    if (!currentUser) return;
    const now = Date.now();
    for (const c of allCallHistory) {
      if (
        c.status === 'ringing' &&
        isCallSessionExpired(c, now) &&
        !expiredCallAttemptedRef.current.has(c.id)
      ) {
        expiredCallAttemptedRef.current.add(c.id);
        void clearNotificationsByTag(`airhub-call-${c.id}`);
        void expireStaleRingingCall(
          c,
          c.callerId === currentUser.uid ? 'missed' : 'expired'
        );
      }
    }
  }, [allCallHistory, currentUser?.uid]);

  useEffect(() => {
    setPwaCallBusy(Boolean(activeCall));
    if (!activeCall) {
      stopIncomingCallRing();
      stopOutgoingRingback();
      releaseWakeLock('alert:call');
      return;
    }

    if (activeCall.status !== 'ringing' || !currentUser) return;

    const expiryMs =
      typeof activeCall.expiresAtMs === 'number' && activeCall.expiresAtMs > 0
        ? activeCall.expiresAtMs
        : (activeCall.createdAt?.toMillis?.() || Date.now()) + CALL_RING_TIMEOUT_MS;
    const remainingMs = Math.max(500, expiryMs - Date.now());

    const timer = window.setTimeout(() => {
      stopIncomingCallRing();
      stopOutgoingRingback();
      releaseWakeLock('alert:call');
      void clearNotificationsByTag(`airhub-call-${activeCall.id}`);
      if (!expiredCallAttemptedRef.current.has(activeCall.id)) {
        expiredCallAttemptedRef.current.add(activeCall.id);
        void expireStaleRingingCall(
          activeCall,
          activeCall.callerId === currentUser.uid ? 'missed' : 'expired'
        );
      }
    }, remainingMs);

    return () => window.clearTimeout(timer);
  }, [activeCall?.id, activeCall?.status, activeCall?.expiresAtMs, currentUser?.uid]);

  const remoteCallUser = useMemo(() => {
    if (!activeCall || !currentUser) return null;
    const allIds = activeCall.participantIds || [activeCall.callerId, activeCall.calleeId];
    const remoteId =
      allIds.find((id) => id !== currentUser.uid) ||
      (activeCall.callerId === currentUser.uid ? activeCall.calleeId : activeCall.callerId);
    const found = mergedProfiles.find((p) => p.uid === remoteId);
    if (found) return found;
    if (activeCall.isGroupCall) {
      return {
        ...currentUser,
        uid: remoteId,
        displayName: activeCall.groupName || 'Group Call',
        handle: '@group',
        avatarUrl: undefined,
      };
    }
    return null;
  }, [activeCall, currentUser, mergedProfiles]);

  // Schedule crisp expiry for Firestore-synced typing & voice recording indicators
  useEffect(() => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;
    const now = Date.now();
    let earliestFutureExpiry: number | null = null;

    for (const conv of conversations) {
      const isA = conv.participantA === uid;
      const candidates = [
        isA ? conv.typingBUntil : conv.typingAUntil,
        isA ? conv.recordingBUntil : conv.recordingAUntil,
      ];
      for (const until of candidates) {
        if (typeof until === 'number' && until > now) {
          if (earliestFutureExpiry === null || until < earliestFutureExpiry) {
            earliestFutureExpiry = until;
          }
        }
      }
    }

    if (earliestFutureExpiry === null) return;
    const delay = Math.max(50, earliestFutureExpiry - now + 40);
    const timer = window.setTimeout(() => {
      setTypingClockMs(Date.now());
    }, delay);
    return () => window.clearTimeout(timer);
  }, [conversations, firebaseUser?.uid, typingClockMs]);

  const { effectiveTypingByAccount, effectiveActivityByAccount } = useMemo((): {
    effectiveTypingByAccount: Record<string, string | null>;
    effectiveActivityByAccount: Record<string, 'idle' | 'typing' | 'recording'>;
  } => {
    const typingMerged: Record<string, string | null> = {};
    const activityMerged: Record<string, 'idle' | 'typing' | 'recording'> = {};
    if (!currentUser) {
      return {
        effectiveTypingByAccount: typingMerged,
        effectiveActivityByAccount: activityMerged,
      };
    }

    for (const [uid, entry] of Object.entries(typingByAccount)) {
      if (entry && entry.targetId) {
        typingMerged[uid] = entry.targetId;
        if (entry.targetId === currentUser.uid) {
          activityMerged[uid] = entry.activity;
        }
      } else {
        typingMerged[uid] = null;
      }
    }

    const now = Math.max(Date.now(), typingClockMs);
    for (const conv of conversations) {
      const isA: boolean = conv.participantA === currentUser.uid;
      const peerUid: string = isA ? conv.participantB : conv.participantA;
      const peerTypingUntil = isA ? conv.typingBUntil : conv.typingAUntil;
      const peerRecordingUntil = isA ? conv.recordingBUntil : conv.recordingAUntil;
      if (typeof peerRecordingUntil === 'number' && peerRecordingUntil > now) {
        typingMerged[peerUid] = currentUser.uid;
        activityMerged[peerUid] = 'recording';
      } else if (typeof peerTypingUntil === 'number' && peerTypingUntil > now) {
        typingMerged[peerUid] = currentUser.uid;
        if (activityMerged[peerUid] !== 'recording') {
          activityMerged[peerUid] = 'typing';
        }
      }
    }

    return {
      effectiveTypingByAccount: typingMerged,
      effectiveActivityByAccount: activityMerged,
    };
  }, [typingByAccount, conversations, currentUser, typingClockMs]);

  const effectiveDecryptedMessages = useMemo(() => {
    if (!isLocalGuest || !localGuestState) return decryptedMessages;
    const base = [...localGuestState.directMessages];
    const seen = new Set(base.map((m) => m.id));
    for (const ov of Object.values(transferOverrides)) {
      if (!seen.has(ov.messageId) && !ov.messageId.startsWith('gmsg_')) {
        base.push({
          id: ov.messageId,
          conversationId: ov.conversationId,
          senderId: ov.senderId,
          recipientId: ov.recipientId,
          text: '',
          encrypted: true,
          createdAtMs: ov.createdAtMs,
          attachment: {
            id: ov.attachmentId || ov.messageId,
            fileName: ov.fileName,
            mimeType: ov.mimeType,
            totalBytes: ov.totalBytes,
            bytesTransferred: ov.bytesTransferred,
            progress: ov.status === 'complete' ? 100 : Math.min(99, ov.progress),
            status: ov.status,
            fileUrl: ov.fileUrl,
            attachmentIv: ov.attachmentIv,
            speedBps: ov.speedBps,
            errorMessage: ov.errorMessage,
          },
        });
      }
    }
    base.sort((a, b) => a.createdAtMs - b.createdAtMs);
    return base;
  }, [isLocalGuest, localGuestState, decryptedMessages, transferOverrides]);

  const effectiveDecryptedGroupMessages = useMemo(() => {
    if (!isLocalGuest || !localGuestState) return decryptedGroupMessages;
    const base = [...localGuestState.groupMessages];
    const seen = new Set(base.map((m) => m.id));
    for (const ov of Object.values(transferOverrides)) {
      if (!seen.has(ov.messageId) && ov.messageId.startsWith('gmsg_')) {
        base.push({
          id: ov.messageId,
          groupId: ov.conversationId,
          senderId: ov.senderId,
          senderName: localGuestState.profile.displayName,
          text: '',
          encrypted: true,
          createdAtMs: ov.createdAtMs,
          attachment: {
            id: ov.attachmentId || ov.messageId,
            fileName: ov.fileName,
            mimeType: ov.mimeType,
            totalBytes: ov.totalBytes,
            bytesTransferred: ov.bytesTransferred,
            progress: ov.status === 'complete' ? 100 : Math.min(99, ov.progress),
            status: ov.status,
            fileUrl: ov.fileUrl,
            attachmentIv: ov.attachmentIv,
            speedBps: ov.speedBps,
            errorMessage: ov.errorMessage,
          },
        });
      }
    }
    base.sort((a, b) => a.createdAtMs - b.createdAtMs);
    return base;
  }, [isLocalGuest, localGuestState, decryptedGroupMessages, transferOverrides]);

  const activeConversationMessages = useMemo(() => {
    if (!currentUser || !activePeer) return [];
    const convId = makeConversationId(currentUser.uid, activePeer.uid);
    return effectiveDecryptedMessages.filter((m) => m.conversationId === convId);
  }, [effectiveDecryptedMessages, currentUser, activePeer]);

  const activeGroupMessages = useMemo(() => {
    if (!activeGroup) return [];
    return effectiveDecryptedGroupMessages.filter((m) => m.groupId === activeGroup.id);
  }, [effectiveDecryptedGroupMessages, activeGroup]);

  const activeGroupTypingActivities = useMemo(() => {
    if (!activeGroup) return [];
    const map = groupTypingByGroup[activeGroup.id] || {};
    const now = Date.now();
    return Object.values(map)
      .filter((entry) => entry.until > now)
      .map((entry) => ({ name: entry.name, activity: entry.activity }));
  }, [groupTypingByGroup, activeGroup]);

  const activeGroupTypingNames = useMemo(
    () => activeGroupTypingActivities.map((e) => e.name),
    [activeGroupTypingActivities]
  );

  const markRoomAsRead = (roomKey: string, latestMessageMs?: number) => {
    if (!currentUser) return;
    const readStamp = Math.max(Date.now(), latestMessageMs || 0);
    if ((roomLastReadRef.current[roomKey] || 0) >= readStamp - 250) return;
    const nextMap = { ...roomLastReadRef.current, [roomKey]: readStamp };
    roomLastReadRef.current = nextMap;
    saveRoomLastReadMap(currentUser.uid, nextMap);
    setRoomLastReadMap((prev) => {
      if ((prev[roomKey] || 0) >= readStamp - 250) return prev;
      return { ...prev, [roomKey]: readStamp };
    });
  };

  const handleNotificationNavigation = (data: AirHubNotificationData) => {
    if (!currentUser) return;
    if (data.kind === 'missed-call') {
      markMissedCallsSeen(currentUser.uid, data.missedCallIds);
      setUnseenMissedCalls(getUnseenMissedCalls(currentUser.uid));
      setSelectedPeerId('');
      setSelectedGroupId('');
      setActiveSection('calls');
      return;
    }
    if (data.peerUid) {
      setSelectedGroupId('');
      setSelectedPeerId(data.peerUid);
      setActiveSection('chats');
      markRoomAsRead(`peer:${data.peerUid}`);
      return;
    }
    if (data.groupId) {
      setSelectedPeerId('');
      setSelectedGroupId(data.groupId);
      setActiveSection('chats');
      markRoomAsRead(`group:${data.groupId}`);
      return;
    }
    if (data.section) {
      setSelectedPeerId('');
      setSelectedGroupId('');
      setActiveSection(data.section);
    }
  };

  const unreadByPeer = useMemo(() => {
    if (!currentUser) return {};
    const counts: Record<string, number> = {};
    for (const m of effectiveDecryptedMessages) {
      if (m.senderId === currentUser.uid) continue;
      if (blockedUids.includes(m.senderId)) continue;
      if (activePeer?.uid === m.senderId && !activeGroup) continue;
      const cutoff = roomLastReadMap[`peer:${m.senderId}`] ?? sessionBootEpochRef.current;
      if (m.createdAtMs > cutoff) {
        counts[m.senderId] = (counts[m.senderId] || 0) + 1;
      }
    }
    return counts;
  }, [effectiveDecryptedMessages, currentUser, blockedUids, activePeer?.uid, activeGroup, roomLastReadMap]);

  const unreadByGroup = useMemo(() => {
    if (!currentUser) return {};
    const counts: Record<string, number> = {};
    for (const m of effectiveDecryptedGroupMessages) {
      if (m.senderId === currentUser.uid) continue;
      if (activeGroup?.id === m.groupId) continue;
      const cutoff = roomLastReadMap[`group:${m.groupId}`] ?? sessionBootEpochRef.current;
      if (m.createdAtMs > cutoff) {
        counts[m.groupId] = (counts[m.groupId] || 0) + 1;
      }
    }
    return counts;
  }, [effectiveDecryptedGroupMessages, currentUser, activeGroup?.id, roomLastReadMap]);

  const totalUnreadCount = useMemo(
    () =>
      Object.values(unreadByPeer).reduce((acc, n) => acc + (n || 0), 0) +
      Object.values(unreadByGroup).reduce((acc, n) => acc + (n || 0), 0),
    [unreadByPeer, unreadByGroup]
  );

  // Mark currently open chat/group as read automatically while visible or when tab regains focus
  useEffect(() => {
    if (!currentUser) return;
    const syncActiveRoomRead = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (activePeer && !activeGroup) {
        let maxPeerMsgMs = 0;
        let addedSeen = false;
        for (const m of decryptedMessages) {
          if (m.senderId === activePeer.uid || m.recipientId === activePeer.uid) {
            if (m.createdAtMs > maxPeerMsgMs) maxPeerMsgMs = m.createdAtMs;
            if (!seenLiveMsgIdsRef.current.has(m.id)) {
              seenLiveMsgIdsRef.current.add(m.id);
              addedSeen = true;
            }
          }
        }
        if (addedSeen) {
          saveNotifiedMessageIds(currentUser.uid, seenLiveMsgIdsRef.current);
        }
        markRoomAsRead(`peer:${activePeer.uid}`, maxPeerMsgMs);
        void clearNotificationsByTag(`airhub-msg-${activePeer.uid}`);
      } else if (activeGroup) {
        let maxGroupMsgMs = 0;
        let addedSeen = false;
        for (const gm of decryptedGroupMessages) {
          if (gm.groupId === activeGroup.id) {
            if (gm.createdAtMs > maxGroupMsgMs) maxGroupMsgMs = gm.createdAtMs;
            if (!seenLiveMsgIdsRef.current.has(gm.id)) {
              seenLiveMsgIdsRef.current.add(gm.id);
              addedSeen = true;
            }
          }
        }
        if (addedSeen) {
          saveNotifiedMessageIds(currentUser.uid, seenLiveMsgIdsRef.current);
        }
        markRoomAsRead(`group:${activeGroup.id}`, maxGroupMsgMs);
        void clearNotificationsByTag(`airhub-grp-${activeGroup.id}`);
      }
    };

    syncActiveRoomRead();
    document.addEventListener('visibilitychange', syncActiveRoomRead);
    window.addEventListener('focus', syncActiveRoomRead);
    return () => {
      document.removeEventListener('visibilitychange', syncActiveRoomRead);
      window.removeEventListener('focus', syncActiveRoomRead);
    };
  }, [
    currentUser?.uid,
    activePeer?.uid,
    activeGroup?.id,
    decryptedMessages,
    decryptedGroupMessages,
  ]);

  // Update PWA App Icon Badge
  useEffect(() => {
    void updatePwaAppBadge(totalUnreadCount + unseenMissedCalls.length);
  }, [totalUnreadCount, unseenMissedCalls.length]);

  // Global audio unlock & screen wake listeners
  useEffect(() => {
    installAudioUnlockListeners();
    installWakeVisibilityListeners();

    if (typeof BroadcastChannel === 'undefined') return;
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel('airhub-wake');
      channel.onmessage = (evt: MessageEvent) => {
        const msg = evt.data as { type?: string; kind?: string } | undefined;
        if (msg?.type === 'AIRHUB_WAKE_ALERT') {
          acquireWakeLock(`bc:${msg.kind || 'alert'}`);
          window.setTimeout(() => releaseWakeLock(`bc:${msg.kind || 'alert'}`), 15_000);
          unlockAudioEngine();
        }
      };
    } catch {
      channel = null;
    }
    return () => {
      try {
        channel?.close();
      } catch {
        // ignore
      }
    };
  }, []);

  // Automatically ask for Voice, Video & Alert permissions right after login if not yet granted
  useEffect(() => {
    if (!firebaseUser || !currentUser || !privateSettings) return;
    if (startupPermCheckedUidRef.current === currentUser.uid) return;
    startupPermCheckedUidRef.current = currentUser.uid;

    let cancelled = false;
    void checkMediaPermissionStatus().then((perm) => {
      if (cancelled) return;
      const bothUnknown = perm.camera === 'unknown' && perm.microphone === 'unknown';
      let alreadyPromptedUnknown = false;
      try {
        alreadyPromptedUnknown =
          localStorage.getItem(`airhub_startup_perm_done_${currentUser.uid}`) === '1';
      } catch {
        // ignore
      }
      if (bothUnknown && alreadyPromptedUnknown) return;

      const missingMedia = perm.camera !== 'granted' || perm.microphone !== 'granted';
      if (missingMedia) {
        setMediaPrompt((prev) =>
          prev ? prev : { mode: 'video', purpose: 'startup-setup' }
        );
      }
    });

    return () => {
      cancelled = true;
    };
  }, [currentUser?.uid, privateSettings?.uid]);

  // Listen to Service Worker notification clicks, push arrivals, call cancellations, & wake events
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onSwMessage = (evt: MessageEvent) => {
      const payload = evt.data as
        | {
            type?: string;
            data?: AirHubNotificationData & { eventId?: string; eventType?: string };
            action?: string;
            callId?: string;
            foreground?: boolean;
          }
        | undefined;
      if (!payload) return;
      if (payload.type === 'AIRHUB_WAKE_ALERT') {
        acquireWakeLock('sw-wake');
        window.setTimeout(() => releaseWakeLock('sw-wake'), 15_000);
        unlockAudioEngine();
        return;
      }
      if (payload.type === 'AIRHUB_CALL_TERMINATED') {
        stopIncomingCallRing();
        stopOutgoingRingback();
        releaseWakeLock('alert:call');
        if (payload.callId) {
          void clearNotificationsByTag(`airhub-call-${payload.callId}`);
        }
        if (currentUser) {
          void syncMissedStateFromServer(currentUser.uid).then(({ calls }) => {
            if (calls.length > 0) {
              setParticipantCalls((prev) => {
                const map = new Map<string, CallSessionDoc>();
                for (const c of prev) map.set(c.id, c);
                for (const c of calls) map.set(c.id, c);
                return Array.from(map.values());
              });
            }
          });
        }
        return;
      }
      if (payload.type === 'AIRHUB_PUSH_RECEIVED') {
        type PushPayloadMeta = AirHubNotificationData & {
          eventId?: string;
          messageId?: string;
          eventType?: string;
        };
        const pushEnvelope = payload as {
          data?: PushPayloadMeta;
          payload?: PushPayloadMeta;
        };
        const pushData = pushEnvelope.data || pushEnvelope.payload;
        if (pushData?.eventId) {
          seenSwPushEventIdsRef.current.add(pushData.eventId);
        }
        if (pushData?.messageId) {
          seenSwPushEventIdsRef.current.add(pushData.messageId);
          seenSwPushEventIdsRef.current.add(`msg:${pushData.messageId}`);
        }
        if (currentUser && (pushData?.kind === 'call' || payload.foreground === false)) {
          void syncMissedStateFromServer(currentUser.uid).then(({ calls }) => {
            if (calls.length > 0) {
              setParticipantCalls((prev) => {
                const map = new Map<string, CallSessionDoc>();
                for (const c of prev) map.set(c.id, c);
                for (const c of calls) map.set(c.id, c);
                return Array.from(map.values());
              });
            }
          });
        }
        return;
      }
      if (payload.type !== 'AIRHUB_NOTIFICATION_CLICK' || !payload.data) return;
      clearAlertTitleFlash();
      if (payload.action === 'mark-seen' && currentUser && payload.data.kind === 'missed-call') {
        markMissedCallsSeen(currentUser.uid, payload.data.missedCallIds);
        setUnseenMissedCalls(getUnseenMissedCalls(currentUser.uid));
        return;
      }
      if (payload.action === 'answer' && payload.data.kind === 'call' && payload.data.callId) {
        void handleRequestCallAccept(payload.data.callId);
        return;
      }
      if (payload.action === 'decline' && payload.data.kind === 'call' && currentUser) {
        stopIncomingCallRing();
        stopOutgoingRingback();
        if (payload.data.callId) {
          void clearNotificationsByTag(`airhub-call-${payload.data.callId}`);
        }
        if (activeCall && (!payload.data.callId || activeCall.id === payload.data.callId)) {
          void leaveMultiCallSessionDoc(activeCall, currentUser.uid, 'declined');
        } else if (payload.data.callId) {
          void declineCallById(payload.data.callId, currentUser.uid);
        }
        return;
      }
      handleNotificationNavigation(payload.data);
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, [currentUser?.uid, activeCall]);

  // Live Browser & PWA Push Notifications on incoming 1:1 & Group Messages
  useEffect(() => {
    if (!currentUser) return;
    const now = Date.now();
    const allConvsHydrated =
      convsLoadedRef.current &&
      conversations.every((c) => hydratedConvIdsRef.current.has(c.id));
    const allGroupsHydrated =
      joinedGroupsLoadedRef.current &&
      joinedGroups.every((g) => hydratedGroupIdsRef.current.has(g.id));
    const readyToArm =
      now >= msgNotifArmedAtRef.current &&
      privateLoaded &&
      allConvsHydrated &&
      allGroupsHydrated;

    if (readyToArm && !initialHistorySettledRef.current) {
      initialHistorySettledRef.current = true;
    }
    const armed = initialHistorySettledRef.current;
    let seenChanged = false;

    for (const m of decryptedMessages) {
      if (seenLiveMsgIdsRef.current.has(m.id)) continue;
      seenLiveMsgIdsRef.current.add(m.id);
      seenChanged = true;

      if (!armed) continue;
      if (m.senderId === currentUser.uid) continue;
      if (blockedUids.includes(m.senderId)) continue;
      if (m.decryptionError) continue;

      // Never re-fire historical messages created well before this session started or already marked read
      const lastReadCutoff = roomLastReadRef.current[`peer:${m.senderId}`] ?? 0;
      if (m.createdAtMs <= lastReadCutoff) continue;
      if (m.createdAtMs < sessionBootEpochRef.current - 15_000) continue;

      const viewingThisChat =
        activePeer?.uid === m.senderId &&
        !activeGroup &&
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible' &&
        document.hasFocus();

      if (!viewingThisChat) {
        recordUnreadMessageTimestamp(currentUser.uid, m.createdAtMs);
        const sender = mergedProfiles.find((p) => p.uid === m.senderId);
        const alreadyShownBySw =
          seenSwPushEventIdsRef.current.has(m.id) ||
          seenSwPushEventIdsRef.current.has(`msg:${m.id}`);
        if (notificationPrefs.messagePushEnabled && !alreadyShownBySw) {
          const body = m.attachment
            ? `Sent ${m.attachment.fileName}`
            : formatMessagePreviewText(m.text);

          void deliverPushNotification(
            {
              dedupeKey: `msg:${m.id}`,
              title: sender?.displayName || 'New Encrypted Message',
              body: body || 'New message',
              tag: `airhub-msg-${m.senderId}`,
              renotify: true,
              vibrate: notificationPrefs.vibrationEnabled ? [160, 70, 160] : undefined,
              silent: !notificationPrefs.soundEnabled,
              data: {
                kind: 'message',
                peerUid: m.senderId,
                section: 'chats',
                url: `/?chat=${encodeURIComponent(m.senderId)}`,
              },
            },
            handleNotificationNavigation
          );
        }
        wakeDeviceForAlert({
          title: sender?.displayName || 'New Encrypted Message',
          kind: 'message',
          vibrationEnabled: notificationPrefs.vibrationEnabled,
          skipVibration: true,
          durationMs: 8000,
        });
        playMessageNotificationChime(
          notificationPrefs.soundEnabled,
          notificationPrefs.vibrationEnabled
        );
      } else {
        playMessageInChatChime(notificationPrefs.soundEnabled);
      }
    }

    for (const gm of decryptedGroupMessages) {
      if (seenLiveMsgIdsRef.current.has(gm.id)) continue;
      seenLiveMsgIdsRef.current.add(gm.id);
      seenChanged = true;

      if (!armed) continue;
      if (gm.senderId === currentUser.uid) continue;
      if (gm.decryptionError) continue;

      const lastReadCutoff = roomLastReadRef.current[`group:${gm.groupId}`] ?? 0;
      if (gm.createdAtMs <= lastReadCutoff) continue;
      if (gm.createdAtMs < sessionBootEpochRef.current - 15_000) continue;

      const viewingThisGroup =
        activeGroup?.id === gm.groupId &&
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible' &&
        document.hasFocus();

      if (!viewingThisGroup) {
        recordUnreadMessageTimestamp(currentUser.uid, gm.createdAtMs);
        const grp = allGroups.find((g) => g.id === gm.groupId);
        const alreadyShownBySw =
          seenSwPushEventIdsRef.current.has(gm.id) ||
          seenSwPushEventIdsRef.current.has(`msg:${gm.id}`);
        if (notificationPrefs.groupPushEnabled && !alreadyShownBySw) {
          const preview = gm.attachment
            ? `Sent ${gm.attachment.fileName}`
            : formatMessagePreviewText(gm.text);

          void deliverPushNotification(
            {
              dedupeKey: `gmsg:${gm.id}`,
              title: grp ? `${gm.senderName} · ${grp.name}` : gm.senderName,
              body: preview || 'New group message',
              tag: `airhub-grp-${gm.groupId}`,
              renotify: true,
              vibrate: notificationPrefs.vibrationEnabled ? [160, 70, 160] : undefined,
              silent: !notificationPrefs.soundEnabled,
              data: {
                kind: 'group-message',
                groupId: gm.groupId,
                section: 'chats',
                url: `/?group=${encodeURIComponent(gm.groupId)}`,
              },
            },
            handleNotificationNavigation
          );
        }
        wakeDeviceForAlert({
          title: grp ? `${gm.senderName} · ${grp.name}` : gm.senderName,
          kind: 'message',
          vibrationEnabled: notificationPrefs.vibrationEnabled,
          skipVibration: true,
          durationMs: 8000,
        });
        playMessageNotificationChime(
          notificationPrefs.soundEnabled,
          notificationPrefs.vibrationEnabled
        );
      } else {
        playMessageInChatChime(notificationPrefs.soundEnabled);
      }
    }

    if (seenChanged) {
      saveNotifiedMessageIds(currentUser.uid, seenLiveMsgIdsRef.current);
    }
  }, [
    currentUser?.uid,
    decryptedMessages,
    decryptedGroupMessages,
    activePeer?.uid,
    activeGroup?.id,
    blockedUids,
    mergedProfiles,
    allGroups,
    conversations,
    joinedGroups,
    privateLoaded,
    hydrationTick,
    notificationPrefs,
  ]);

  // High-priority Wake Alert & Push Notification for incoming 1:1 & Group Calls
  useEffect(() => {
    if (!currentUser || !activeCall || !remoteCallUser) return;
    const isIncoming =
      activeCall.status === 'ringing' &&
      !isCallSessionExpired(activeCall) &&
      activeCall.callerId !== currentUser.uid &&
      !(activeCall.activeParticipantIds || []).includes(currentUser.uid);

    if (!isIncoming) {
      void clearNotificationsByTag(`airhub-call-${activeCall.id}`);
      releaseWakeLock('alert:call');
      return;
    }

    if (notifiedCallIdsRef.current.has(activeCall.id)) return;
    notifiedCallIdsRef.current.add(activeCall.id);

    const callerTitle = activeCall.groupName || remoteCallUser.displayName;
    wakeDeviceForAlert({
      title: `Incoming ${activeCall.mode === 'video' ? 'Video' : 'Voice'} Call · ${callerTitle}`,
      kind: 'call',
      vibrationEnabled: notificationPrefs.vibrationEnabled,
      skipVibration: true,
      durationMs: 35_000,
    });

    const alreadyShownBySw = seenSwPushEventIdsRef.current.has(`call:ring:${activeCall.id}`);
    if (notificationPrefs.callPushEnabled && !alreadyShownBySw) {
      void deliverPushNotification(
        {
          dedupeKey: `call:${activeCall.id}`,
          title: `Incoming ${activeCall.mode === 'video' ? 'Video' : 'Voice'} Call`,
          body: `${callerTitle} is calling you on AirHub`,
          tag: `airhub-call-${activeCall.id}`,
          requireInteraction: true,
          renotify: true,
          vibrate: notificationPrefs.vibrationEnabled
            ? [500, 300, 500, 300, 500]
            : undefined,
          silent: !notificationPrefs.soundEnabled,
          data: {
            kind: 'call',
            callId: activeCall.id,
            section: 'calls',
            url: '/?section=calls',
          },
          actions: [
            { action: 'answer', title: 'Answer' },
            { action: 'decline', title: 'Decline' },
          ],
        },
        handleNotificationNavigation
      );
    }
  }, [currentUser?.uid, activeCall, remoteCallUser, notificationPrefs]);

  // Missed Calls Registry Sync (Once seen in Calls tab or notification, NEVER reminded again)
  useEffect(() => {
    if (!currentUser) return;
    const byId = new Map<string, CallSessionDoc>();
    for (const c of allCallHistory) byId.set(c.id, c);

    const missedList = Array.from(byId.values())
      .filter((c) => {
        const isOutgoing = c.callerId === currentUser.uid;
        return (
          !isOutgoing &&
          c.status === 'ended' &&
          !(c.activeParticipantIds || []).includes(currentUser.uid)
        );
      })
      .map((c) => {
        const peer = mergedProfiles.find((p) => p.uid === c.callerId);
        return {
          callId: c.id,
          title: c.groupName || peer?.displayName || 'Encrypted Caller',
          mode: c.mode,
          isGroupCall: Boolean(c.isGroupCall),
          missedAtMs: c.updatedAt?.toMillis?.() || c.createdAt?.toMillis?.() || Date.now(),
        };
      });

    const isViewingCalls = activeSection === 'calls' && !activePeer && !activeGroup;
    syncMissedCallsRegistry(currentUser.uid, missedList, isViewingCalls);
    if (isViewingCalls) {
      markMissedCallsSeen(currentUser.uid);
    }
    setUnseenMissedCalls(getUnseenMissedCalls(currentUser.uid));
  }, [
    currentUser?.uid,
    allCallHistory,
    mergedProfiles,
    activeSection,
    activePeer?.uid,
    activeGroup?.id,
  ]);

  // WhatsApp-style Hourly/Daily Message Cycle & Daily Missed-Call Reminder Loop
  useEffect(() => {
    if (!currentUser) return;

    const runChecks = async () => {
      const unreadPeers = Object.keys(unreadByPeer).filter((k) => (unreadByPeer[k] || 0) > 0);
      const unreadGroups = Object.keys(unreadByGroup).filter((k) => (unreadByGroup[k] || 0) > 0);
      const newestUnread = decryptedMessages
        .filter((m) => m.senderId !== currentUser.uid && (unreadByPeer[m.senderId] || 0) > 0)
        .sort((a, b) => b.createdAtMs - a.createdAtMs)[0];
      const newestSender = newestUnread
        ? mergedProfiles.find((p) => p.uid === newestUnread.senderId)?.displayName
        : undefined;

      await evaluateAlertCycle({
        uid: currentUser.uid,
        prefs: notificationPrefs,
        totalUnreadCount,
        unreadRoomCount: unreadPeers.length + unreadGroups.length,
        newestUnreadSender: newestSender,
        onClickInPage: handleNotificationNavigation,
      });

      await evaluateDailyMissedCallReminders({
        uid: currentUser.uid,
        prefs: notificationPrefs,
        onClickInPage: handleNotificationNavigation,
      });
    };

    void runChecks();
    const timer = window.setInterval(() => void runChecks(), 30_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void runChecks();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [
    currentUser?.uid,
    notificationPrefs,
    totalUnreadCount,
    unreadByPeer,
    unreadByGroup,
    decryptedMessages,
    mergedProfiles,
  ]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setAuthError(
          `Domain "${host}" is not yet in Firebase Authentication → Settings → Authorized domains (project gen-lang-client-0843911933). Add "${host}" there and retry.`
        );
      } else {
        setAuthError(err instanceof Error ? err.message : 'Google sign-in failed');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleGuestSignIn = async (guestName?: string) => {
    setSigningIn(true);
    setAuthError(null);
    const desiredName = guestName?.trim();
    try {
      let guestCred;
      try {
        guestCred = await signInAnonymously(auth);
      } catch (anonErr) {
        const code = (anonErr as { code?: string } | null)?.code || '';
        const providerDisabled =
          code === 'auth/operation-not-allowed' ||
          code === 'auth/admin-restricted-operation' ||
          code === 'auth/configuration-not-found';
        if (!providerDisabled) {
          throw anonErr;
        }
        // Fallback: real Firebase account via Email/Password guest registration (never an offline demo)
        const randTag =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
            : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
        const guestEmail = `guest_${randTag}@guest.airhub.app`;
        const guestSecret = `AirHub#${randTag}!${Math.random().toString(36).slice(2, 10)}`;
        try {
          guestCred = await createUserWithEmailAndPassword(auth, guestEmail, guestSecret);
        } catch (emailFallbackErr) {
          const fallbackCode = (emailFallbackErr as { code?: string } | null)?.code || '';
          if (
            fallbackCode === 'auth/operation-not-allowed' ||
            fallbackCode === 'auth/admin-restricted-operation' ||
            fallbackCode === 'auth/configuration-not-found'
          ) {
            throw new Error(
              'Guest sign-up requires Anonymous or Email/Password sign-in enabled in Firebase Console (https://console.firebase.google.com/project/gen-lang-client-0843911933/authentication/providers), or sign in with Google above.'
            );
          }
          throw emailFallbackErr;
        }
      }

      const guestUid = guestCred.user.uid;
      const { privateKey, publicKeyJwk, syncedKeyJwk } =
        await generateAndStoreIdentityKeyPair(guestUid);
      const shortTag = guestUid.slice(-4).toUpperCase();
      const cleanDisplayName = desiredName || `Guest ${shortTag}`;
      await createUserAccountDocs({
        uid: guestUid,
        email: '',
        displayName: cleanDisplayName,
        handle: normalizeHandle('', cleanDisplayName),
        accountType: 'personal',
        role: 'Guest Explorer',
        location: 'AirHub Guest',
        bio: 'Live Guest Account · End-to-End Encrypted',
        accentColor: '#10B981',
        isGuest: true,
        publicKeyJwk,
        e2eeSyncedKey: syncedKeyJwk,
      });
      setMyPrivateKey(privateKey);
      const keys = await loadAllLocalIdentityKeys(guestUid);
      setSyncedIdentityRing(keys);
      if (keys[0]) setMyPublicKeyX(keys[0].x);
      toast.success('Guest account created — you can message & request chats with real AirHub users!');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Guest sign-up failed');
    } finally {
      setSigningIn(false);
    }
  };

  const handleEmailAuth = async (params: {
    mode: 'signup' | 'signin';
    email: string;
    password: string;
  }) => {
    const cleanEmail = params.email.trim();
    if (!cleanEmail || !params.password) {
      setAuthError('Enter both your email address and password.');
      return;
    }
    if (params.mode === 'signup' && params.password.length < 6) {
      setAuthError('Password must be at least 6 characters.');
      return;
    }
    setSigningIn(true);
    setAuthError(null);
    try {
      if (params.mode === 'signup') {
        await createUserWithEmailAndPassword(auth, cleanEmail, params.password);
        toast.success('Account created — finish your AirHub profile below.');
      } else {
        await signInWithEmailAndPassword(auth, cleanEmail, params.password);
      }
    } catch (err) {
      const code = (err as { code?: string } | null)?.code || '';
      if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
        setAuthError(
          'Email/Password sign-up is not yet enabled in Firebase Console (https://console.firebase.google.com/project/gen-lang-client-0843911933/authentication/providers). Enable Email/Password there or Continue with Google.'
        );
      } else if (code === 'auth/email-already-in-use') {
        setAuthError('An account with that email already exists. Switch to Sign In instead.');
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setAuthError('Incorrect email or password.');
      } else if (code === 'auth/weak-password') {
        setAuthError('Please choose a password with at least 6 characters.');
      } else if (code === 'auth/invalid-email') {
        setAuthError('Please enter a valid email address.');
      } else {
        setAuthError(err instanceof Error ? err.message : 'Email authentication failed');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleUpgradeGuest = async () => {
    const user = auth.currentUser;
    if (!user) {
      await handleGoogleSignIn();
      return;
    }
    const isGuestUser =
      user.isAnonymous ||
      Boolean(user.email?.endsWith('@guest.airhub.app')) ||
      Boolean(currentUser?.isGuest);
    if (!isGuestUser) return;
    try {
      const result = await linkWithPopup(user, googleProvider);
      await result.user.getIdToken(true);
      const linkedEmail = result.user.email || user.email || '';
      await upgradeGuestProfileToStandard(user.uid, linkedEmail);
      toast.success('Guest account linked to Google and upgraded!');
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      if (code === 'auth/credential-already-in-use') {
        toast.error('That Google account already exists on AirHub. Sign out and sign in with Google directly.');
      } else {
        toast.error(formatAppError(err, 'Unable to link Google account'));
      }
    }
  };

  useEffect(() => {
    const now = Date.now();
    if (!firebaseUser || !privateLoaded) return;
    const isGuestFirebase =
      firebaseUser.isAnonymous ||
      Boolean(firebaseUser.email?.endsWith('@guest.airhub.app')) ||
      Boolean(currentUser?.isGuest);
    if (isGuestFirebase && currentUser?.guestExpiresAtMs) {
      if (now > currentUser.guestExpiresAtMs) {
        toast.error('Guest session has expired (2-hour limit). Please sign in again.');
        void handleSignOut();
        return;
      }
    }
    if (!isGuestFirebase && !isSuperAdmin && profileLoaded && ownProfile && !currentUser?.phoneVerified) {
      if (!privateSettings?.phoneDeadlineAtMs) {
        const deadline = now + 3 * 24 * 60 * 60 * 1000;
        void backfillPhoneDeadlineIfMissing(firebaseUser.uid, deadline);
      } else if (now > privateSettings.phoneDeadlineAtMs) {
        if (privateSettings.accountStatus !== 'suspended') {
          void markAccountSuspendedAndNotifyEmail(
            firebaseUser.uid,
            currentUser?.displayName || 'AirHub User',
            privateSettings
          );
        }
      }
    }
  }, [firebaseUser, currentUser, ownProfile, profileLoaded, privateSettings, privateLoaded, isSuperAdmin]);

  const handleSignOut = async () => {
    stopIncomingCallRing();
    stopOutgoingRingback();
    if (auth.currentUser) {
      await cleanupPushTokensOnSignOut(auth.currentUser);
    }
    clearLocalGuestSession();
    setLocalGuestState(null);
    clearDerivedKeyCache();
    clearDecryptedAttachmentCache();
    aesKeyCacheRef.current.clear();
    importedKeysRef.current.clear();
    realtimeClient.setAccount(null);
    if (auth.currentUser) {
      await signOut(auth);
    }
  };

  const activeChatTheme: AirHubThemeId =
    localChatTheme || toAirHubThemeId(privateSettings?.chatTheme);

  const handleChangeChatTheme = (themeId: AirHubThemeId) => {
    setLocalChatTheme(themeId);
    try {
      localStorage.setItem('airhub_chat_theme', themeId);
    } catch {
      // ignore storage errors
    }
    if (currentUser && privateSettings) {
      void updateUserChatTheme(currentUser.uid, privateSettings, toFirestoreThemeId(themeId)).catch(
        (err) => toast.error(formatAppError(err, 'Unable to save chat theme'))
      );
    }
  };

  const handleSelectPeer = (peerId: string) => {
    setSelectedGroupId('');
    setSelectedPeerId(peerId);
    markRoomAsRead(`peer:${peerId}`);
    void clearNotificationsByTag(`airhub-msg-${peerId}`);
  };

  const handleSelectGroup = (groupId: string) => {
    setSelectedPeerId('');
    setSelectedGroupId(groupId);
    markRoomAsRead(`group:${groupId}`);
    void clearNotificationsByTag(`airhub-grp-${groupId}`);
  };

  const handleStartChatFromDirectory = (peer: UserPublicProfile) => {
    setExtraPeers((prev) => (prev.some((p) => p.uid === peer.uid) ? prev : [peer, ...prev]));
    handleSelectPeer(peer.uid);
    setActiveSection('chats');
  };

  const handleBlockUser = (uid: string) => {
    setBlockedUids((prev) => {
      if (prev.includes(uid)) return prev;
      const next = [...prev, uid];
      try {
        localStorage.setItem('airhub_blocked_uids', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    if (selectedPeerId === uid) setSelectedPeerId('');
  };

  const handleUnblockUser = (uid: string) => {
    setBlockedUids((prev) => {
      const next = prev.filter((id) => id !== uid);
      try {
        localStorage.setItem('airhub_blocked_uids', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleOptimisticMessage = (msg: DecryptedMessage) => {
    if (!msg.attachment) return;
    setTransferOverrides((prev) => ({
      ...prev,
      [msg.id]: {
        messageId: msg.id,
        attachmentId: msg.attachment!.id,
        conversationId: msg.conversationId,
        senderId: msg.senderId,
        recipientId: msg.recipientId,
        fileName: msg.attachment!.fileName,
        mimeType: msg.attachment!.mimeType,
        totalBytes: msg.attachment!.totalBytes,
        bytesTransferred: 0,
        progress: 1,
        speedBps: 0,
        status: 'uploading',
        createdAtMs: msg.createdAtMs,
      },
    }));
  };

  const handleOptimisticGroupMessage = (msg: DecryptedGroupMessage) => {
    if (!msg.attachment) return;
    setTransferOverrides((prev) => ({
      ...prev,
      [msg.id]: {
        messageId: msg.id,
        attachmentId: msg.attachment!.id,
        conversationId: msg.groupId,
        senderId: msg.senderId,
        recipientId: '',
        fileName: msg.attachment!.fileName,
        mimeType: msg.attachment!.mimeType,
        totalBytes: msg.attachment!.totalBytes,
        bytesTransferred: 0,
        progress: 1,
        speedBps: 0,
        status: 'uploading',
        createdAtMs: msg.createdAtMs,
      },
    }));
  };

  const handleLocalAttachmentProgress = (
    messageId: string,
    progress: number,
    bytesTransferred: number,
    speedBps: number
  ) => {
    setTransferOverrides((prev) => {
      const curr = prev[messageId];
      if (!curr || curr.status !== 'uploading') return prev;
      return {
        ...prev,
        [messageId]: {
          ...curr,
          progress: Math.max(curr.progress, progress),
          bytesTransferred: Math.max(curr.bytesTransferred, bytesTransferred),
          speedBps,
        },
      };
    });
  };

  const handleLocalAttachmentError = (messageId: string, errorMessage: string) => {
    setTransferOverrides((prev) => {
      const curr = prev[messageId];
      if (!curr) return prev;
      if (errorMessage === 'Transfer cancelled') {
        const next = { ...prev };
        delete next[messageId];
        return next;
      }
      return {
        ...prev,
        [messageId]: {
          ...curr,
          status: 'error',
          errorMessage,
        },
      };
    });
  };

  const handleRequestCallStart = async (
    mode: 'audio' | 'video',
    targetPeer: UserPublicProfile | null = activePeer
  ) => {
    if (!currentUser || !targetPeer || !privateSettings) return;
    if (isLocalGuest && !auth.currentUser) {
      toast.info('Connect a Google account in Profile → Upgrade with Google for live multi-device calls.');
      return;
    }
    setExtraPeers((prev) =>
      prev.some((p) => p.uid === targetPeer.uid) ? prev : [targetPeer, ...prev]
    );
    try {
      const { checkMediaPermissionStatus } = await import('./lib/callTransport');
      const perm = await checkMediaPermissionStatus();
      const needsPrompt =
        (mode === 'video' && (perm.camera !== 'granted' || perm.microphone !== 'granted')) ||
        (mode === 'audio' && perm.microphone !== 'granted');

      if (needsPrompt) {
        setMediaPrompt({ mode, purpose: 'start-call', peerUid: targetPeer.uid });
        return;
      }

      await startCallSessionDoc({
        callerId: currentUser.uid,
        callerDisplayName: currentUser.displayName,
        calleeId: targetPeer.uid,
        participantIds: [currentUser.uid, targetPeer.uid],
        mode,
        relayOnly: privateSettings.relayOnlyMode,
      });
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to start call'));
    }
  };

  const handleRequestGroupCallStart = async (mode: 'audio' | 'video', grp: GroupDoc) => {
    if (!currentUser || !privateSettings) return;
    if (isLocalGuest && !auth.currentUser) {
      toast.info('Connect a Google account in Profile → Upgrade with Google for live group calls.');
      return;
    }
    const otherMembers = grp.memberIds.filter((id) => id !== currentUser.uid);
    if (otherMembers.length === 0) {
      toast.error('Add at least one member to start a group call');
      return;
    }

    try {
      const { checkMediaPermissionStatus } = await import('./lib/callTransport');
      const perm = await checkMediaPermissionStatus();
      const needsPrompt =
        (mode === 'video' && (perm.camera !== 'granted' || perm.microphone !== 'granted')) ||
        (mode === 'audio' && perm.microphone !== 'granted');

      if (needsPrompt) {
        setMediaPrompt({ mode, purpose: 'start-group-call', group: grp });
        return;
      }

      await startCallSessionDoc({
        callerId: currentUser.uid,
        callerDisplayName: currentUser.displayName,
        calleeId: otherMembers[0],
        participantIds: grp.memberIds.slice(0, 12),
        isGroupCall: true,
        groupId: grp.id,
        groupName: grp.name,
        mode,
        relayOnly: privateSettings.relayOnlyMode,
      });
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to start group call'));
    }
  };

  const handleRequestCallAccept = async (callId: string) => {
    if (!currentUser) return;
    let targetCall = activeCall && activeCall.id === callId ? activeCall : null;
    if (!targetCall) {
      try {
        const snap = await getDocFromServer(doc(db, 'calls', callId)).catch(() =>
          getDoc(doc(db, 'calls', callId))
        );
        if (snap.exists()) {
          targetCall = snap.data() as CallSessionDoc;
        }
      } catch {
        targetCall = null;
      }
    }
    if (!targetCall) {
      toast.error('Incoming call no longer exists');
      return;
    }
    if (targetCall.status === 'ended' || isCallSessionExpired(targetCall)) {
      stopIncomingCallRing();
      void clearNotificationsByTag(`airhub-call-${callId}`);
      toast.info('This incoming call already ended or expired');
      return;
    }

    try {
      const { checkMediaPermissionStatus } = await import('./lib/callTransport');
      const perm = await checkMediaPermissionStatus();
      const needsPrompt =
        (targetCall.mode === 'video' &&
          (perm.camera !== 'granted' || perm.microphone !== 'granted')) ||
        (targetCall.mode === 'audio' && perm.microphone !== 'granted');

      if (needsPrompt) {
        setMediaPrompt({ mode: targetCall.mode, purpose: 'accept-call', callId });
        return;
      }

      stopIncomingCallRing();
      void clearNotificationsByTag(`airhub-call-${callId}`);
      await acceptCallSessionDoc(callId, currentUser.uid);
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to join call'));
    }
  };

  const handleConfirmMediaPermissions = async (selection: {
    audioDeviceId: string;
    videoDeviceId: string;
    grantedMode: 'audio' | 'video';
  }) => {
    setSelectedMediaDevices({
      audioDeviceId: selection.audioDeviceId,
      videoDeviceId: selection.videoDeviceId,
    });
    const pending = mediaPrompt;
    setMediaPrompt(null);
    if (!pending) return;

    if (pending.purpose === 'startup-setup' && currentUser) {
      try {
        localStorage.setItem(`airhub_startup_perm_done_${currentUser.uid}`, '1');
      } catch {
        // ignore
      }
      setShowPushBanner(getNotificationPermissionState() === 'default');
      if (auth.currentUser && getNotificationPermissionState() === 'granted') {
        void syncPushSubscription({ user: auth.currentUser, forceRefresh: true });
      }
      toast.success('Voice, video, and wake alerts are ready for calls');
      try {
        const bgKey = `airhub_bg_perm_done_${currentUser.uid}`;
        if (
          localStorage.getItem(bgKey) !== '1' &&
          getNotificationPermissionState() !== 'granted'
        ) {
          localStorage.setItem(bgKey, '1');
          setBackgroundPermOpen(true);
        }
      } catch {
        // ignore
      }
    } else if (pending.purpose === 'start-call' && currentUser && privateSettings) {
      const targetUid = pending.peerUid || activePeer?.uid;
      if (targetUid) {
        try {
          await startCallSessionDoc({
            callerId: currentUser.uid,
            callerDisplayName: currentUser.displayName,
            calleeId: targetUid,
            participantIds: [currentUser.uid, targetUid],
            mode: selection.grantedMode,
            relayOnly: privateSettings.relayOnlyMode,
          });
        } catch (err) {
          toast.error(formatAppError(err, 'Unable to start call'));
        }
      }
    } else if (
      pending.purpose === 'start-group-call' &&
      pending.group &&
      currentUser &&
      privateSettings
    ) {
      const others = pending.group.memberIds.filter((id) => id !== currentUser.uid);
      if (others.length > 0) {
        try {
          await startCallSessionDoc({
            callerId: currentUser.uid,
            callerDisplayName: currentUser.displayName,
            calleeId: others[0],
            participantIds: pending.group.memberIds.slice(0, 12),
            isGroupCall: true,
            groupId: pending.group.id,
            groupName: pending.group.name,
            mode: selection.grantedMode,
            relayOnly: privateSettings.relayOnlyMode,
          });
        } catch (err) {
          toast.error(formatAppError(err, 'Unable to start group call'));
        }
      }
    } else if (pending.purpose === 'accept-call' && pending.callId && currentUser) {
      stopIncomingCallRing();
      void clearNotificationsByTag(`airhub-call-${pending.callId}`);
      try {
        await acceptCallSessionDoc(pending.callId, currentUser.uid);
      } catch (err) {
        toast.error(formatAppError(err, 'Unable to join call'));
      }
    }
  };

  if (!authReady || (firebaseUser && (!profileLoaded || !privateLoaded || (signingIn && (!currentUser || !privateSettings))))) {
    return (
      <>
        <AppShellShimmer />
        <Toaster richColors position="top-center" />
      </>
    );
  }

  if ((!firebaseUser && !isLocalGuest) || !currentUser || !privateSettings) {
    return (
      <>
        <AuthScreen
          firebaseUser={firebaseUser}
          onGoogleSignIn={handleGoogleSignIn}
          onGuestSignIn={handleGuestSignIn}
          onEmailAuth={handleEmailAuth}
          onSignOut={handleSignOut}
          onProfileCreated={(privateKey) => {
            setMyPrivateKey(privateKey);
            if (firebaseUser) {
              void loadAllLocalIdentityKeys(firebaseUser.uid).then((keys) => {
                setSyncedIdentityRing(keys);
                if (keys[0]) setMyPublicKeyX(keys[0].x);
              });
            }
          }}
          authError={authError}
          signingIn={signingIn}
        />
        <Toaster richColors position="top-center" />
      </>
    );
  }

  const accessTier = currentUser.verifiedBadge || 'none';
  const hasActiveRoom = Boolean(activePeer || activeGroup);
  const isAccountScreenMobile = !hasActiveRoom && activeSection === 'account';

  const sectionTitle =
    activeSection === 'updates'
      ? 'Updates'
      : activeSection === 'communities'
      ? 'Communities'
      : activeSection === 'calls'
      ? 'Calls'
      : activeSection === 'directory'
      ? 'Directory'
      : activeSection === 'account'
      ? 'Profile'
      : 'AirHub';

  const navItems: Array<{
    id: PrimarySection;
    label: string;
    renderIcon: (active: boolean) => React.ReactNode;
    badge?: number;
  }> = [
    {
      id: 'chats',
      label: 'Chats',
      renderIcon: (active) => <AnimatedMessageIcon className="w-5 h-5 relative z-10" active={active} />,
      badge: totalUnreadCount,
    },
    {
      id: 'updates',
      label: 'Updates',
      renderIcon: (active) => <AnimatedStatusOrbitIcon className="w-5 h-5 relative z-10" active={active} />,
    },
    {
      id: 'communities',
      label: 'Communities',
      renderIcon: (active) => <AnimatedCommunitiesIcon className="w-5 h-5 relative z-10" active={active} />,
    },
    {
      id: 'calls',
      label: 'Calls',
      renderIcon: (active) => (
        <AnimatedPhoneRingIcon
          className="w-5 h-5 relative z-10"
          active={active}
          ringing={unseenMissedCalls.length > 0}
        />
      ),
      badge: unseenMissedCalls.length,
    },
  ];

  const handleDesktopNavClick = (section: PrimarySection) => {
    setActiveSection(section);
    if (section === 'calls' && currentUser) {
      markMissedCallsSeen(currentUser.uid);
      setUnseenMissedCalls([]);
    }
    if (section === 'account') {
      setSelectedPeerId('');
      setSelectedGroupId('');
    }
  };

  const workspaceTransitionKey = activePeer
    ? `peer:${activePeer.uid}`
    : activeGroup
    ? `group:${activeGroup.id}`
    : `section:${activeSection}`;

  return (
    <MotionConfig reducedMotion="user">
    <div
      data-access-tier={accessTier}
      className="h-[100dvh] flex bg-background text-foreground overflow-hidden"
    >
      {/* Desktop Far-Left Navigation Rail */}
      <aside className="hidden md:flex w-[68px] shrink-0 bg-rail border-r border-border flex-col items-center justify-between py-3 px-1.5 z-20">
        <div className="flex flex-col items-center gap-1.5 w-full">
          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={() => handleDesktopNavClick('chats')}
            title="AirHub"
            className="mb-2 rounded-xl overflow-hidden shadow-sm cursor-pointer"
          >
            <AirHubLogo className="w-9 h-9" />
          </motion.button>

          {navItems.map((item) => {
            const active = activeSection === item.id;
            return (
              <motion.button
                key={item.id}
                type="button"
                whileTap={{ scale: 0.92 }}
                onClick={() => handleDesktopNavClick(item.id)}
                title={item.label}
                className={`relative w-12 h-11 rounded-2xl grid place-items-center transition-colors cursor-pointer ${
                  active
                    ? 'text-accent-foreground'
                    : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="desktop-rail-pill"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-2xl bg-accent -z-0"
                  />
                )}
                {item.renderIcon(active)}
                {item.badge && item.badge > 0 ? (
                  <span className="absolute top-1 right-1 z-20 min-w-[16px] h-4 px-1 rounded-full bg-primary text-primary-foreground text-[10px] font-bold grid place-items-center tabular-nums">
                    {item.badge}
                  </span>
                ) : null}
              </motion.button>
            );
          })}

          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={() => handleDesktopNavClick('directory')}
            title="Global Directory"
            className={`relative w-12 h-11 rounded-2xl grid place-items-center transition-colors cursor-pointer ${
              activeSection === 'directory'
                ? 'text-accent-foreground'
                : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
            }`}
          >
            {activeSection === 'directory' && (
              <motion.span
                layoutId="desktop-rail-pill"
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                className="absolute inset-0 rounded-2xl bg-accent -z-0"
              />
            )}
            <AnimatedGlobeIcon className="w-5 h-5 relative z-10" active={activeSection === 'directory'} />
          </motion.button>
        </div>

        <div className="flex flex-col items-center gap-1.5 w-full">
          {isSuperAdmin && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.9 }}
              onClick={() => setAdminOpen(true)}
              title="Super Admin Console"
              className="w-11 h-11 rounded-2xl hover:bg-amber-500/15 grid place-items-center cursor-pointer"
            >
              <VerifiedSealSvg tier="gold" className="w-5 h-5" />
            </motion.button>
          )}

          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            onClick={toggleColorMode}
            title={colorMode === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            className="w-11 h-11 rounded-2xl text-muted-foreground hover:bg-secondary hover:text-foreground grid place-items-center cursor-pointer"
          >
            <AnimatedThemeOrbIcon className="w-5 h-5" isDark={colorMode === 'dark'} />
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            onClick={() => setQrOpen(true)}
            title="QR Profile Share"
            className="w-11 h-11 rounded-2xl text-muted-foreground hover:bg-secondary hover:text-foreground grid place-items-center cursor-pointer"
          >
            <AnimatedQrMatrixIcon className="w-5 h-5" />
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            onClick={() => setSettingsOpen(true)}
            title="Settings"
            className="w-11 h-11 rounded-2xl text-muted-foreground hover:bg-secondary hover:text-foreground grid place-items-center cursor-pointer"
          >
            <AnimatedSettingsGearIcon className="w-5 h-5" />
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            onClick={() => handleDesktopNavClick('account')}
            title="Account Profile"
            className={`w-11 h-11 rounded-full grid place-items-center transition-all cursor-pointer ${
              activeSection === 'account' ? 'ring-2 ring-primary' : 'hover:ring-2 hover:ring-border'
            }`}
          >
            <Avatar className="w-8 h-8">
              {currentUser.avatarUrl && (
                <AvatarImage src={currentUser.avatarUrl} alt={currentUser.displayName} />
              )}
              <AvatarFallback
                className="text-white text-xs font-semibold"
                style={{ backgroundColor: currentUser.accentColor }}
              >
                {currentUser.displayName.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
          </motion.button>
        </div>
      </aside>

      {/* Master List Column (Mobile Primary Screen OR Desktop Middle Column) */}
      <aside
        className={`${
          hasActiveRoom || isAccountScreenMobile ? 'hidden md:flex' : 'flex'
        } relative w-full md:w-[372px] lg:w-[390px] border-r border-border flex-col bg-card shrink-0 min-h-0`}
      >
        {/* Top App Header */}
        <header className="px-4 py-3 border-b border-border/70 airhub-glass-header flex items-center justify-between gap-2 shrink-0 pt-safe z-20">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-xl font-bold tracking-tight truncate">
              {sectionTitle === 'AirHub' ? (
                <span className="flex items-center gap-2">
                  <AirHubLogo className="w-7 h-7 rounded-lg md:hidden shrink-0 shadow-xs" />
                  <span className="text-primary">AirHub</span>
                  {currentUser.isGuest && (
                    <button
                      type="button"
                      onClick={() => void handleUpgradeGuest()}
                      className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 cursor-pointer"
                      title="Guest Mode active · Tap to upgrade with Google"
                    >
                      Guest
                    </button>
                  )}
                  <VerifiedBadge
                    tier={currentUser.verifiedBadge}
                    perks={currentUser.badgePerks}
                    size="sm"
                    interactive
                  />
                </span>
              ) : (
                sectionTitle
              )}
            </h1>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <Button
              size="icon"
              variant="ghost"
              className="h-10 w-10 rounded-full"
              onClick={() => setQrOpen(true)}
              title="Share Profile QR Code"
            >
              <AnimatedQrMatrixIcon className="w-5 h-5" />
            </Button>

            <Button
              size="icon"
              variant="ghost"
              className="h-10 w-10 rounded-full"
              onClick={() => setGlobalSearchOpen(true)}
              title="Global directory & community search"
            >
              <AnimatedSearchPulseIcon className="w-5 h-5" />
            </Button>

            <Button
              size="icon"
              variant="ghost"
              className="md:hidden h-10 w-10 rounded-full"
              onClick={toggleColorMode}
              title={colorMode === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            >
              <AnimatedThemeOrbIcon className="w-5 h-5" isDark={colorMode === 'dark'} />
            </Button>

            <div className="relative">
              <Button
                size="icon"
                variant={mobileMenuOpen ? 'secondary' : 'ghost'}
                className="h-10 w-10 rounded-full"
                onClick={() => setMobileMenuOpen((v) => !v)}
                title="Menu"
              >
                <MoreVertical className="w-5 h-5" />
              </Button>

              {mobileMenuOpen && (
                <div
                  onMouseLeave={() => setMobileMenuOpen(false)}
                  className="absolute right-0 top-full mt-1.5 w-52 rounded-2xl bg-popover border border-border shadow-xl p-1.5 z-40 sheet-enter"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setGroupCreateOpen(true);
                    }}
                    className="w-full h-10 px-3 rounded-xl text-left text-xs font-medium hover:bg-secondary flex items-center gap-2.5 cursor-pointer"
                  >
                    <Users className="w-4 h-4 text-primary" />
                    <span>New group / community</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setActiveSection('directory');
                    }}
                    className="w-full h-10 px-3 rounded-xl text-left text-xs font-medium hover:bg-secondary flex items-center gap-2.5 cursor-pointer"
                  >
                    <AnimatedGlobeIcon className="w-4 h-4 text-primary" />
                    <span>Global directory</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setActiveSection('account');
                      setSelectedPeerId('');
                      setSelectedGroupId('');
                    }}
                    className="w-full h-10 px-3 rounded-xl text-left text-xs font-medium hover:bg-secondary flex items-center gap-2.5 cursor-pointer"
                  >
                    <UserCircle2 className="w-4 h-4 text-primary" />
                    <span>Account &amp; Profile</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setSettingsOpen(true);
                    }}
                    className="w-full h-10 px-3 rounded-xl text-left text-xs font-medium hover:bg-secondary flex items-center gap-2.5 cursor-pointer"
                  >
                    <AnimatedSettingsGearIcon className="w-4 h-4 text-primary" />
                    <span>Settings</span>
                  </button>
                  {isSuperAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        setAdminOpen(true);
                      }}
                      className="w-full h-10 px-3 rounded-xl text-left text-xs font-semibold hover:bg-amber-500/10 flex items-center gap-2.5 cursor-pointer"
                    >
                      <VerifiedSealSvg tier="gold" className="w-4 h-4" />
                      <span>Super Admin Console</span>
                    </button>
                  )}
                  <div className="px-2 pt-1 mt-1 border-t border-border/60">
                    <a
                      href="/airhub-lite-debug.apk"
                      download="airhub-lite-debug.apk"
                      className="w-full h-9 px-3 rounded-xl text-xs font-semibold bg-primary text-primary-foreground flex items-center gap-2"
                    >
                      <Smartphone className="w-4 h-4" />
                      <span>Download Android APK</span>
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Push Notification Prompt & Once-Seen Missed Call Reminder Banners */}
        {showPushBanner && (
          <div className="mx-3 mt-2 rounded-2xl bg-accent/80 border border-primary/20 px-3 py-2 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <Bell className="w-4 h-4 text-primary shrink-0" />
              <span className="text-xs font-medium truncate">
                Enable push alerts for messages &amp; calls
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  unlockAudioEngine();
                  void requestPushNotificationPermission().then((res) => {
                    setShowPushBanner(false);
                    if (res === 'granted') {
                      if (auth.currentUser) {
                        void syncPushSubscription({ user: auth.currentUser, forceRefresh: true });
                      }
                      playMessageNotificationChime(
                        notificationPrefs.soundEnabled,
                        notificationPrefs.vibrationEnabled
                      );
                      toast.success('Push notifications & sound alerts active for AirHub');
                    } else if (res === 'denied') {
                      toast.info('Notifications blocked — enable in site permissions');
                    }
                  });
                }}
                className="h-7 px-2.5 rounded-full bg-primary text-primary-foreground text-[11px] font-semibold cursor-pointer"
              >
                Enable
              </button>
              <button
                type="button"
                onClick={() => {
                  dismissPushPromptBanner();
                  setShowPushBanner(false);
                }}
                className="w-6 h-6 rounded-full hover:bg-background/50 grid place-items-center text-muted-foreground cursor-pointer"
                aria-label="Dismiss push prompt"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {unseenMissedCalls.length > 0 && activeSection !== 'calls' && (
          <div className="mx-3 mt-2 rounded-2xl bg-destructive/10 border border-destructive/25 px-3 py-2 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                markMissedCallsSeen(currentUser.uid);
                setUnseenMissedCalls([]);
                setSelectedPeerId('');
                setSelectedGroupId('');
                setActiveSection('calls');
              }}
              className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
            >
              <PhoneMissed className="w-4 h-4 text-destructive shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground truncate">
                  {unseenMissedCalls.length === 1
                    ? `Missed call from ${unseenMissedCalls[0].title}`
                    : `${unseenMissedCalls.length} missed calls`}
                </p>
                <p className="text-[10px] text-muted-foreground truncate">
                  Daily reminder · Tap to view (clears once seen)
                </p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => {
                markMissedCallsSeen(currentUser.uid);
                setUnseenMissedCalls([]);
              }}
              className="w-6 h-6 rounded-full hover:bg-background/50 grid place-items-center text-muted-foreground shrink-0 cursor-pointer"
              title="Mark seen"
              aria-label="Mark missed calls seen"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Master Section Content (Animated Page Switcher) */}
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeSection}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="flex-1 flex flex-col min-h-0"
            >
              {activeSection === 'updates' ? (
                <Suspense fallback={<FeedListShimmer />}>
                  <UpdatesView
                    currentUser={currentUser}
                    statuses={effectiveStatuses}
                    publicCommunities={effectivePublicCommunities}
                    allUsers={mergedProfiles}
                    onOpenCommunity={(grp) => handleSelectGroup(grp.id)}
                    onCreateChannel={() => setGroupCreateOpen(true)}
                    onReplyToAuthor={(uid) => handleSelectPeer(uid)}
                    mode="sidebar"
                  />
                </Suspense>
              ) : activeSection === 'communities' ? (
                <Suspense fallback={<FeedListShimmer />}>
                  <CommunitiesView
                    currentUser={currentUser}
                    groups={effectiveJoinedGroups}
                    publicCommunities={effectivePublicCommunities}
                    onCreateCommunity={() => setGroupCreateOpen(true)}
                    onBrowsePublic={() => setGlobalSearchOpen(true)}
                    onSelectGroup={(grp) => handleSelectGroup(grp.id)}
                    mode="sidebar"
                  />
                </Suspense>
              ) : activeSection === 'calls' ? (
                <Suspense fallback={<FeedListShimmer />}>
                  <CallsView
                    currentUser={currentUser}
                    calls={allCallHistory}
                    contacts={contacts}
                    onStartCall={(peer, mode) => void handleRequestCallStart(mode, peer)}
                    onStartGroupCallModal={() => setGroupCreateOpen(true)}
                    mode="sidebar"
                  />
                </Suspense>
              ) : activeSection === 'directory' ? (
                <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin">
                  <FriendsPanel
                    me={currentUser}
                    contacts={contacts}
                    onlineAccounts={onlineAccounts}
                    blockedUids={blockedUids}
                    onBlockUser={handleBlockUser}
                    onUnblockUser={handleUnblockUser}
                    onStartChat={handleStartChatFromDirectory}
                    onOpenGlobalSearch={() => setGlobalSearchOpen(true)}
                    onCreateGroup={() => setGroupCreateOpen(true)}
                  />
                </div>
              ) : (
                <ChatList
                  me={currentUser}
                  contacts={contacts}
                  conversations={effectiveConversations}
                  messages={effectiveDecryptedMessages}
                  groups={effectiveJoinedGroups}
                  onlineAccounts={onlineAccounts}
                  typingByAccount={effectiveTypingByAccount}
                  activityByAccount={effectiveActivityByAccount}
                  unreadByPeer={unreadByPeer}
                  unreadByGroup={unreadByGroup}
                  blockedUids={blockedUids}
                  activeStatusAuthorIds={activeStatusAuthorIds}
                  activePeerId={activePeer?.uid || ''}
                  activeGroupId={activeGroup?.id || ''}
                  onSelect={handleSelectPeer}
                  onSelectGroup={handleSelectGroup}
                  onCreateGroup={() => setGroupCreateOpen(true)}
                  onOpenDirectory={() => setGlobalSearchOpen(true)}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Mobile Floating Action Button (FAB) */}
        <motion.button
          type="button"
          whileTap={{ scale: 0.9 }}
          onClick={() => {
            if (activeSection === 'communities') {
              setGroupCreateOpen(true);
            } else {
              setGlobalSearchOpen(true);
            }
          }}
          className="md:hidden absolute right-4 bottom-[76px] z-20 w-14 h-14 rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30 hover:bg-primary/90 grid place-items-center cursor-pointer"
          title={activeSection === 'communities' ? 'New community' : 'New chat or call'}
        >
          <AnimatedPlusFabIcon className="w-6 h-6" />
        </motion.button>

        {/* Mobile 4-Tab Bottom Navigation Bar */}
        <nav className="md:hidden border-t border-border airhub-glass-header px-2 py-1.5 pb-safe flex items-center justify-around gap-1 shrink-0">
          {navItems.map((item) => {
            const active = activeSection === item.id;
            return (
              <motion.button
                key={item.id}
                type="button"
                whileTap={{ scale: 0.92 }}
                onClick={() => {
                  setActiveSection(item.id);
                  if (item.id === 'calls' && currentUser) {
                    markMissedCallsSeen(currentUser.uid);
                    setUnseenMissedCalls([]);
                  }
                }}
                className="flex-1 flex flex-col items-center justify-center gap-0.5 py-1 cursor-pointer"
              >
                <span
                  className={`relative w-14 h-8 rounded-full grid place-items-center transition-colors ${
                    active ? 'text-accent-foreground' : 'text-muted-foreground'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="mobile-tab-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-full bg-accent -z-0"
                    />
                  )}
                  {item.renderIcon(active)}
                  {item.badge && item.badge > 0 ? (
                    <span className="absolute -top-0.5 right-2 z-20 min-w-[16px] h-4 px-1 rounded-full bg-primary text-primary-foreground text-[10px] font-bold grid place-items-center tabular-nums">
                      {item.badge}
                    </span>
                  ) : null}
                </span>
                <span
                  className={`text-[11px] font-semibold ${
                    active ? 'text-foreground' : 'text-muted-foreground'
                  }`}
                >
                  {item.label}
                </span>
              </motion.button>
            );
          })}
        </nav>

        <footer className="hidden md:flex px-3 py-2.5 border-t border-border text-[11px] text-muted-foreground items-center gap-1.5 justify-center shrink-0">
          <AnimatedShieldLockIcon className="w-3.5 h-3.5 text-primary" active /> End-to-end encrypted
        </footer>
      </aside>

      {/* Main Content Workspace (Active Chat/Group OR Contextual Workspace / Mobile Account Hub) */}
      <main
        className={`${
          hasActiveRoom || isAccountScreenMobile ? 'flex' : 'hidden md:flex'
        } flex-1 flex-col min-w-0 h-full overflow-hidden`}
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={workspaceTransitionKey}
            initial={{ opacity: 0, x: 14 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -10 }}
            transition={{ duration: 0.17, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-1 min-w-0 w-full min-h-0 overflow-hidden"
          >
          {activePeer ? (
            <>
              <ChatView
                key={activePeer.uid}
                currentUser={currentUser}
                peer={activePeer}
                conversation={activeConversation}
                messages={activeConversationMessages}
                myPrivateKey={myPrivateKey}
                conversationAesKey={activeConversationKey}
                chatTheme={activeChatTheme}
                isPeerOnline={onlineAccounts.includes(activePeer.uid)}
                isPeerTyping={effectiveTypingByAccount[activePeer.uid] === currentUser.uid}
                peerActivity={effectiveActivityByAccount[activePeer.uid] || 'idle'}
                showInfoDrawer={showInfoDrawer}
                contacts={contacts}
                groups={allGroups}
                onToggleInfoDrawer={() => setShowInfoDrawer((v) => !v)}
                onBack={() => setSelectedPeerId('')}
                onOptimisticMessage={handleOptimisticMessage}
                onLocalAttachmentProgress={handleLocalAttachmentProgress}
                onLocalAttachmentError={handleLocalAttachmentError}
                onStartCall={(mode) => void handleRequestCallStart(mode, activePeer)}
              />

              {showInfoDrawer && (
                <Suspense
                  fallback={
                    <aside className="hidden lg:flex w-[320px] xl:w-[340px] shrink-0 border-l border-border bg-card flex-col">
                      <FeedListShimmer count={5} />
                    </aside>
                  }
                >
                  <ContactInfoDrawer
                    contact={activePeer}
                    conversation={activeConversation}
                    currentUserUid={currentUser.uid}
                    myIsGuest={Boolean(firebaseUser?.isAnonymous || currentUser.isGuest)}
                    myPhoneNumber={privateSettings?.phoneNumber}
                    myPhoneVerified={Boolean(currentUser.phoneVerified)}
                    sharedPeerPhone={sharedPeerPhone}
                    isMyPhoneSharedWithPeer={isMyPhoneSharedWithPeer}
                    messages={activeConversationMessages}
                    isOnline={onlineAccounts.includes(activePeer.uid)}
                    onStartCall={(mode) => void handleRequestCallStart(mode, activePeer)}
                    onToggleSharePhone={async (share) => {
                      if (share) {
                        if (!privateSettings?.phoneNumber || !currentUser.phoneVerified) {
                          setShowPhoneVerifyModal(true);
                          return;
                        }
                        await grantPhoneShare(currentUser.uid, activePeer.uid, privateSettings.phoneNumber);
                        toast.success(`Shared your phone number with ${activePeer.displayName}`);
                      } else {
                        await revokePhoneShare(currentUser.uid, activePeer.uid);
                        toast.success(`Hid your phone number from ${activePeer.displayName}`);
                      }
                    }}
                    onRespondRequest={async (decision) => {
                      await respondToConversationRequest(currentUser.uid, activePeer.uid, decision);
                      toast.success(decision === 'accepted' ? 'Message request accepted' : 'Message request declined');
                    }}
                    onOpenPhoneVerify={() => setShowPhoneVerifyModal(true)}
                    onClose={() => setShowInfoDrawer(false)}
                  />
                </Suspense>
              )}
            </>
          ) : activeGroup ? (
            <Suspense fallback={<ChatThreadShimmer />}>
              <GroupChatView
                key={activeGroup.id}
                currentUser={currentUser}
                group={activeGroup}
                messages={activeGroupMessages}
                groupAesKey={activeGroupAesKey}
                myPrivateKey={myPrivateKey}
                chatTheme={activeChatTheme}
                allUsers={mergedProfiles}
                onlineAccounts={onlineAccounts}
                contacts={contacts}
                groups={allGroups}
                typingNames={activeGroupTypingNames}
                typingActivities={activeGroupTypingActivities}
                showInfoDrawer={showInfoDrawer}
                onToggleInfoDrawer={() => setShowInfoDrawer((v) => !v)}
                onBack={() => setSelectedGroupId('')}
                onOptimisticMessage={handleOptimisticGroupMessage}
                onLocalAttachmentProgress={handleLocalAttachmentProgress}
                onLocalAttachmentError={handleLocalAttachmentError}
                onStartGroupCall={(mode) => void handleRequestGroupCallStart(mode, activeGroup)}
              />

              {showInfoDrawer && (
                <GroupInfoDrawer
                  group={activeGroup}
                  currentUser={currentUser}
                  allUsers={mergedProfiles}
                  messages={activeGroupMessages}
                  onlineAccounts={onlineAccounts}
                  onStartGroupCall={(mode) => void handleRequestGroupCallStart(mode, activeGroup)}
                  onLeftGroup={() => {
                    setSelectedGroupId('');
                    setShowInfoDrawer(false);
                  }}
                  onClose={() => setShowInfoDrawer(false)}
                />
              )}
            </Suspense>
          ) : activeSection === 'account' ? (
            <div className="flex-1 flex flex-col min-w-0 h-full">
              <header className="md:hidden px-3 py-2.5 border-b border-border airhub-glass-header flex items-center gap-2 shrink-0 pt-safe">
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-10 w-10 rounded-full"
                  onClick={() => setActiveSection('chats')}
                  aria-label="Back"
                >
                  <ArrowLeft className="w-5 h-5" />
                </Button>
                <span className="font-bold text-base">Account &amp; Profile</span>
              </header>
              <Suspense fallback={<FeedListShimmer />}>
                <AccountHubView
                  currentUser={currentUser}
                  privateSettings={privateSettings}
                  colorMode={colorMode}
                  activeTheme={activeChatTheme}
                  isSuperAdmin={isSuperAdmin}
                  onToggleColorMode={toggleColorMode}
                  onOpenQr={() => setQrOpen(true)}
                  onOpenSettings={() => setSettingsOpen(true)}
                  onOpenMediaPermissions={() =>
                    setMediaPrompt({ mode: 'video', purpose: 'test-devices' })
                  }
                  onOpenAdmin={() => setAdminOpen(true)}
                  onOpenPhoneVerify={() => setShowPhoneVerifyModal(true)}
                  onUpgradeGuest={handleUpgradeGuest}
                  onSignOut={() => void handleSignOut()}
                />
              </Suspense>
            </div>
          ) : activeSection === 'updates' ? (
            <Suspense fallback={<FeedListShimmer />}>
              <UpdatesView
                currentUser={currentUser}
                statuses={effectiveStatuses}
                publicCommunities={effectivePublicCommunities}
                allUsers={mergedProfiles}
                onOpenCommunity={(grp) => handleSelectGroup(grp.id)}
                onCreateChannel={() => setGroupCreateOpen(true)}
                onReplyToAuthor={(uid) => handleSelectPeer(uid)}
                mode="workspace"
              />
            </Suspense>
          ) : activeSection === 'communities' ? (
            <Suspense fallback={<FeedListShimmer />}>
              <CommunitiesView
                currentUser={currentUser}
                groups={effectiveJoinedGroups}
                publicCommunities={effectivePublicCommunities}
                onCreateCommunity={() => setGroupCreateOpen(true)}
                onBrowsePublic={() => setGlobalSearchOpen(true)}
                onSelectGroup={(grp) => handleSelectGroup(grp.id)}
                mode="workspace"
              />
            </Suspense>
          ) : activeSection === 'calls' ? (
            <Suspense fallback={<FeedListShimmer />}>
              <CallsView
                currentUser={currentUser}
                calls={allCallHistory}
                contacts={contacts}
                onStartCall={(peer, mode) => void handleRequestCallStart(mode, peer)}
                onStartGroupCallModal={() => setGroupCreateOpen(true)}
                mode="workspace"
              />
            </Suspense>
          ) : (
            <div className="flex-1 relative chat-surface grid place-items-center text-center p-8 overflow-hidden">
              <div className="chat-doodle-bg" />
              <motion.div
                initial={{ opacity: 0, y: 12, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                className="relative z-10 max-w-md space-y-5 bg-card/88 backdrop-blur-xl border border-border/80 rounded-3xl p-8 shadow-xl"
              >
                <motion.div
                  animate={{ y: [0, -4, 0] }}
                  transition={{ duration: 3.6, repeat: Infinity, ease: 'easeInOut' }}
                  className="mx-auto w-fit"
                >
                  <AirHubLogo className="w-20 h-20 rounded-3xl shadow-lg shadow-primary/25" />
                </motion.div>
                <div>
                  <h2 className="text-2xl font-bold tracking-tight">AirHub Workspace</h2>
                  <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
                    Select any conversation on the left, explore public communities, or share up to 100 MB encrypted files and animated reactions.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 rounded-full font-semibold"
                    onClick={() => setGlobalSearchOpen(true)}
                  >
                    <AnimatedGlobeIcon className="w-4 h-4 text-primary mr-2" />
                    Directory
                  </Button>
                  <Button
                    type="button"
                    className="h-11 rounded-full bg-primary text-primary-foreground hover:bg-primary/90 font-semibold shadow-sm shadow-primary/20"
                    onClick={() => setGroupCreateOpen(true)}
                  >
                    <AnimatedCommunitiesIcon className="w-4 h-4 mr-2" />
                    New Group
                  </Button>
                </div>
                <p className="text-[11px] text-muted-foreground flex items-center justify-center gap-1.5 pt-2">
                  <AnimatedShieldLockIcon className="w-3.5 h-3.5 text-primary" active />
                  <span>Your personal messages &amp; calls are end-to-end encrypted</span>
                </p>
              </motion.div>
            </div>
          )}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Settings Dialog (Available everywhere via Rail / Menu / Account Hub) */}
      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsDialog
            me={currentUser}
            privateSettings={privateSettings}
            activeTheme={activeChatTheme}
            colorMode={colorMode}
            hasLocalPrivateKey={Boolean(myPrivateKey)}
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
            onThemeChange={handleChangeChatTheme}
            onToggleColorMode={toggleColorMode}
            onOpenMediaPermissions={() =>
              setMediaPrompt({ mode: 'video', purpose: 'test-devices' })
            }
            onOpenBackgroundPermissions={() => setBackgroundPermOpen(true)}
            onOpenPhoneVerify={() => setShowPhoneVerifyModal(true)}
            onUpgradeGuest={handleUpgradeGuest}
            onNotificationPrefsChanged={(prefs) => setNotificationPrefs(prefs)}
            onKeysUpdated={(pk) => {
              setMyPrivateKey(pk);
              if (firebaseUser) {
                void loadAllLocalIdentityKeys(firebaseUser.uid).then((keys) => {
                  setSyncedIdentityRing(keys);
                  if (keys[0]) setMyPublicKeyX(keys[0].x);
                });
              }
            }}
            onSignOut={() => {
              setSettingsOpen(false);
              void handleSignOut();
            }}
          />
        </Suspense>
      )}

      {/* Background Run & Battery Unrestricted Prompt */}
      {backgroundPermOpen && (
        <Suspense fallback={null}>
          <BackgroundPermissionModal
            open={backgroundPermOpen}
            onOpenChange={setBackgroundPermOpen}
            firebaseUser={firebaseUser}
          />
        </Suspense>
      )}

      {/* Profile QR Code Share & Connect Modal */}
      {qrOpen && (
        <Suspense fallback={null}>
          <ProfileQrModal
            open={qrOpen}
            onOpenChange={setQrOpen}
            currentUser={currentUser}
            allUsers={mergedProfiles}
            onConnectUser={handleStartChatFromDirectory}
          />
        </Suspense>
      )}

      {/* Global Directory & Community Search Modal */}
      {globalSearchOpen && (
        <Suspense fallback={null}>
          <GlobalSearchModal
            open={globalSearchOpen}
            onOpenChange={setGlobalSearchOpen}
            currentUser={currentUser}
            allUsers={mergedProfiles}
            publicCommunities={publicCommunities}
            onlineAccounts={onlineAccounts}
            onStartChat={handleStartChatFromDirectory}
            onStartCall={(user, mode) => void handleRequestCallStart(mode, user)}
            onOpenGroup={(grp) => {
              setSelectedPeerId('');
              setSelectedGroupId(grp.id);
              setActiveSection('chats');
            }}
          />
        </Suspense>
      )}

      {/* Group & Community Creation Modal */}
      {groupCreateOpen && (
        <Suspense fallback={null}>
          <GroupCreateModal
            open={groupCreateOpen}
            onOpenChange={setGroupCreateOpen}
            currentUser={currentUser}
            contacts={contacts}
            onCreated={(grp) => {
              setSelectedPeerId('');
              setSelectedGroupId(grp.id);
              setActiveSection('chats');
            }}
          />
        </Suspense>
      )}

      {/* Super Admin Console — strictly gated to mahmudnil48@gmail.com */}
      {isSuperAdmin && firebaseUser && adminOpen && (
        <Suspense fallback={null}>
          <AdminPanel
            open={adminOpen}
            onOpenChange={setAdminOpen}
            currentUser={currentUser}
            currentEmail={firebaseUser.email}
            allUsers={mergedProfiles}
          />
        </Suspense>
      )}

      {/* Camera & Microphone Permission Prompt */}
      {mediaPrompt && (
        <Suspense fallback={null}>
          <MediaPermissionModal
            mode={mediaPrompt.mode}
            startupSetup={mediaPrompt.purpose === 'startup-setup'}
            initialAudioId={selectedMediaDevices.audioDeviceId}
            initialVideoId={selectedMediaDevices.videoDeviceId}
            actionLabel={
              mediaPrompt.purpose === 'start-call' || mediaPrompt.purpose === 'start-group-call'
                ? 'Start Call'
                : mediaPrompt.purpose === 'accept-call'
                ? 'Join Call'
                : mediaPrompt.purpose === 'startup-setup'
                ? 'Finish Setup'
                : 'Save Device Choice'
            }
            onConfirm={(sel) => void handleConfirmMediaPermissions(sel)}
            onCancel={() => setMediaPrompt(null)}
          />
        </Suspense>
      )}

      {/* Active / Incoming Native Audio/Video Multi-Peer Call */}
      <AnimatePresence>
        {activeCall && remoteCallUser && (
          <Suspense fallback={null}>
            <CallOverlay
              call={activeCall}
              currentUser={currentUser}
              privateSettings={privateSettings}
              remoteUser={remoteCallUser}
              allUsers={mergedProfiles}
              contacts={contacts}
              initialAudioDeviceId={selectedMediaDevices.audioDeviceId}
              initialVideoDeviceId={selectedMediaDevices.videoDeviceId}
              notificationPrefs={notificationPrefs}
              onAccept={(id) => void handleRequestCallAccept(id)}
              onHangup={(c) => void leaveMultiCallSessionDoc(c, currentUser.uid)}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {currentUser && privateSettings && (
        <PhoneVerificationModal
          open={
            (!isSuperAdmin &&
              !isLocalGuest &&
              !currentUser.isGuest &&
              !firebaseUser?.isAnonymous &&
              !firebaseUser?.email?.endsWith('@guest.airhub.app') &&
              (Boolean(!currentUser.phoneVerified && privateSettings.accountStatus === 'suspended') ||
               Boolean(!currentUser.phoneVerified && privateSettings.phoneDeadlineAtMs && Date.now() > privateSettings.phoneDeadlineAtMs))) ||
            showPhoneVerifyModal
          }
          mode={
            !isSuperAdmin &&
            !isLocalGuest &&
            !currentUser.isGuest &&
            !firebaseUser?.isAnonymous &&
            !firebaseUser?.email?.endsWith('@guest.airhub.app') &&
            (Boolean(!currentUser.phoneVerified && privateSettings.accountStatus === 'suspended') ||
             Boolean(!currentUser.phoneVerified && privateSettings.phoneDeadlineAtMs && Date.now() > privateSettings.phoneDeadlineAtMs))
              ? 'suspended-gate'
              : 'modal'
          }
          userEmail={firebaseUser?.email || ''}
          currentPhoneNumber={privateSettings.phoneNumber}
          phoneVerificationRequested={Boolean(currentUser.phoneVerificationRequested || privateSettings.phoneVerificationRequested)}
          onClose={() => setShowPhoneVerifyModal(false)}
          onSignOut={() => void handleSignOut()}
        />
      )}

      <OfflineIndicator />
      <Toaster richColors position="top-center" />
    </div>
    </MotionConfig>
  );
}

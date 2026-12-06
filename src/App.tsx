import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  doc,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  Copy,
  Crown,
  Globe,
  Lock,
  LogOut,
  MessageCircle,
  Search,
  Settings,
  UserPlus,
  Users,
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
  UserPrivateAccount,
  UserPublicProfile,
} from './types/chat';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  makeConversationId,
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
  acceptCallSessionDoc,
  clearDecryptedAttachmentCache,
  fetchServerPrivateSettings,
  grantUserVerifiedBadge,
  isSuperAdminEmail,
  leaveMultiCallSessionDoc,
  realtimeClient,
  startCallSessionDoc,
  updateUserChatTheme,
  updateUserProfileDocs,
} from './lib/realtimeClient';
import { setPwaCallBusy } from './lib/pwaUpdater';
import { AuthScreen } from './components/AuthScreen';
import { ChatList } from './components/ChatList';
import { ChatView } from './components/ChatView';
import { FriendsPanel } from './components/FriendsPanel';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { VerifiedBadge } from './components/VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from './components/ui/avatar';
import { Button } from './components/ui/button';
import { Toaster } from './components/ui/sonner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './components/ui/tabs';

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

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [profiles, setProfiles] = useState<UserPublicProfile[]>([]);
  const [extraPeers, setExtraPeers] = useState<UserPublicProfile[]>([]);
  const [ownProfile, setOwnProfile] = useState<UserPublicProfile | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [privateLoaded, setPrivateLoaded] = useState(false);
  const [privateSettings, setPrivateSettings] = useState<UserPrivateAccount | null>(null);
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

  const [onlineAccounts, setOnlineAccounts] = useState<string[]>([]);
  const [typingByAccount, setTypingByAccount] = useState<Record<string, string | null>>({});
  const [groupTypingByGroup, setGroupTypingByGroup] = useState<
    Record<string, Record<string, { name: string; until: number }>>
  >({});
  const [unreadByPeer, setUnreadByPeer] = useState<Record<string, number>>({});

  const [callerCalls, setCallerCalls] = useState<CallSessionDoc[]>([]);
  const [calleeCalls, setCalleeCalls] = useState<CallSessionDoc[]>([]);
  const [participantCalls, setParticipantCalls] = useState<CallSessionDoc[]>([]);

  const [selectedPeerId, setSelectedPeerId] = useState<string>('');
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');
  const [sidebarTab, setSidebarTab] = useState<'chats' | 'friends'>('chats');
  const [showInfoDrawer, setShowInfoDrawer] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [globalSearchOpen, setGlobalSearchOpen] = useState<boolean>(false);
  const [groupCreateOpen, setGroupCreateOpen] = useState<boolean>(false);
  const [adminOpen, setAdminOpen] = useState<boolean>(false);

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
    purpose: 'start-call' | 'start-group-call' | 'accept-call' | 'test-devices';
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
  const [typingClockMs, setTypingClockMs] = useState<number>(() => Date.now());

  const isSuperAdmin = isSuperAdminEmail(firebaseUser?.email);

  // 1. Auth State Listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (user) {
        void testConnection();
      } else {
        clearDerivedKeyCache();
        clearDecryptedAttachmentCache();
        aesKeyCacheRef.current.clear();
        importedKeysRef.current.clear();
        autoGoldSyncedRef.current = false;
        typingTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
        typingTimersRef.current.clear();
        setProfiles([]);
        setExtraPeers([]);
        setOwnProfile(null);
        setProfileLoaded(false);
        setPrivateLoaded(false);
        setPrivateSettings(null);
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
        setTransferOverrides({});
        setActiveConversationKey(null);
        setOnlineAccounts([]);
        setTypingByAccount({});
        setGroupTypingByGroup({});
        setUnreadByPeer({});
        setCallerCalls([]);
        setCalleeCalls([]);
        setParticipantCalls([]);
        setSelectedPeerId('');
        setSelectedGroupId('');
        setAdminOpen(false);
        realtimeClient.setAccount(null);
      }
    });
    return () => unsub();
  }, []);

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

  // 2. Automatic multi-device E2EE keyring synchronization (preserves all historical keys)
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

  // 3. Firestore Listeners (Users, Private Settings, Conversations, Groups/Communities, Multi-Party Calls)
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
        handleFirestoreError(error, OperationType.GET, ownProfilePath);
      }
    );

    const usersQuery = query(
      collection(db, 'users'),
      where('availability', 'in', ['available', 'in-call', 'busy', 'away'])
    );
    const unsubUsers = onSnapshot(
      usersQuery,
      (snap) => {
        setProfiles(snap.docs.map((d) => d.data() as UserPublicProfile));
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'users');
      }
    );

    const privatePath = `users/${uid}/private/settings`;
    const unsubPrivate = onSnapshot(
      doc(db, 'users', uid, 'private', 'settings'),
      (snap) => {
        setPrivateSettings(snap.exists() ? (snap.data() as UserPrivateAccount) : null);
        setPrivateLoaded(true);
      },
      (error) => {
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
      },
      (error) => {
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
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'groups');
      }
    );

    const publicGroupsQuery = query(
      collection(db, 'groups'),
      where('isPublic', '==', true)
    );
    const unsubPublicGroups = onSnapshot(
      publicGroupsQuery,
      (snap) => {
        setPublicCommunities(snap.docs.map((d) => d.data() as GroupDoc));
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'groups');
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
      (error) => handleFirestoreError(error, OperationType.LIST, 'calls')
    );
    const unsubCallee = onSnapshot(
      calleeQuery,
      (snap) => setCalleeCalls(snap.docs.map((d) => d.data() as CallSessionDoc)),
      (error) => handleFirestoreError(error, OperationType.LIST, 'calls')
    );
    const unsubParticipant = onSnapshot(
      participantQuery,
      (snap) => setParticipantCalls(snap.docs.map((d) => d.data() as CallSessionDoc)),
      (error) => handleFirestoreError(error, OperationType.LIST, 'calls')
    );

    return () => {
      unsubOwnProfile();
      unsubUsers();
      unsubPrivate();
      unsubConvs();
      unsubJoinedGroups();
      unsubPublicGroups();
      unsubCaller();
      unsubCallee();
      unsubParticipant();
    };
  }, [authReady, firebaseUser?.uid]);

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

      const mergeAndSet = () => {
        const byId = new Map<string, EncryptedMessageDoc>();
        for (const d of sentDocs) byId.set(d.id, d);
        for (const d of receivedDocs) byId.set(d.id, d);
        setRawMessagesByConv((prev) => ({
          ...prev,
          [convId]: Array.from(byId.values()),
        }));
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
            mergeAndSet();
          },
          (error) => handleFirestoreError(error, OperationType.LIST, path)
        )
      );

      unsubs.push(
        onSnapshot(
          receivedQuery,
          (snap) => {
            receivedDocs = snap.docs.map((d) => d.data() as EncryptedMessageDoc);
            mergeAndSet();
          },
          (error) => handleFirestoreError(error, OperationType.LIST, path)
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
          },
          (error) => handleFirestoreError(error, OperationType.LIST, path)
        )
      );
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, firebaseUser?.uid, joinedGroupIdsKey]);

  // 5. WebSocket realtime events (presence, 1:1 + group typing, attachment progress)
  useEffect(() => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;

    const unsub = realtimeClient.subscribe((event, payload) => {
      if (event === 'presence:update') {
        const p = payload as { onlineAccounts: string[] };
        setOnlineAccounts(p.onlineAccounts || []);
      } else if (event === 'typing:state') {
        const p = payload as { accountId: string; targetId: string | null; groupId?: string };
        if (p.groupId) {
          setGroupTypingByGroup((prev) => {
            const nextGroup = { ...(prev[p.groupId!] || {}) };
            if (p.targetId) {
              const senderProf = profiles.find((u) => u.uid === p.accountId);
              nextGroup[p.accountId] = {
                name: senderProf?.displayName?.split(' ')[0] || 'Someone',
                until: Date.now() + 3800,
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
        setTypingByAccount((prev) => ({ ...prev, [p.accountId]: p.targetId }));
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
          return {
            ...prev,
            [p.messageId]: {
              ...curr,
              status: 'error',
              errorMessage: p.errorMessage,
            },
          };
        });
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

  const currentUser = useMemo(
    () =>
      ownProfile ||
      (firebaseUser ? profiles.find((p) => p.uid === firebaseUser.uid) || null : null),
    [ownProfile, profiles, firebaseUser]
  );

  const mergedProfiles = useMemo(() => {
    const byUid = new Map<string, UserPublicProfile>();
    for (const p of profiles) byUid.set(p.uid, p);
    for (const p of extraPeers) {
      if (!byUid.has(p.uid)) byUid.set(p.uid, p);
    }
    if (ownProfile) byUid.set(ownProfile.uid, ownProfile);
    return Array.from(byUid.values());
  }, [ownProfile, profiles, extraPeers]);

  const contacts = useMemo(
    () => mergedProfiles.filter((p) => p.uid !== firebaseUser?.uid),
    [mergedProfiles, firebaseUser?.uid]
  );

  const allGroups = useMemo(() => {
    const byId = new Map<string, GroupDoc>();
    for (const g of publicCommunities) byId.set(g.id, g);
    for (const g of joinedGroups) byId.set(g.id, g);
    return Array.from(byId.values());
  }, [joinedGroups, publicCommunities]);

  const activePeer = useMemo(() => {
    if (!selectedPeerId || selectedGroupId) return null;
    return contacts.find((c) => c.uid === selectedPeerId) || null;
  }, [contacts, selectedPeerId, selectedGroupId]);

  const activeGroup = useMemo(() => {
    if (!selectedGroupId) return null;
    return allGroups.find((g) => g.id === selectedGroupId) || null;
  }, [allGroups, selectedGroupId]);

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

        out.push({
          id: raw.id,
          conversationId: raw.conversationId,
          senderId: raw.senderId,
          recipientId: raw.recipientId,
          text: plainText,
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

          out.push({
            id: raw.id,
            groupId: raw.groupId,
            senderId: raw.senderId,
            senderName: raw.senderName,
            senderAvatarUrl: raw.senderAvatarUrl,
            senderBadge: raw.senderBadge,
            text: plainText,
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

  const activeCall = useMemo(() => {
    const byId = new Map<string, CallSessionDoc>();
    for (const c of [...callerCalls, ...calleeCalls, ...participantCalls]) {
      if (c.status !== 'ended') byId.set(c.id, c);
    }
    return (
      Array.from(byId.values()).sort(
        (a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)
      )[0] || null
    );
  }, [callerCalls, calleeCalls, participantCalls]);

  useEffect(() => {
    setPwaCallBusy(Boolean(activeCall));
  }, [activeCall]);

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

  // Schedule crisp expiry for Firestore-synced typing indicators
  useEffect(() => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;
    const now = Date.now();
    let earliestFutureExpiry: number | null = null;

    for (const conv of conversations) {
      const peerTypingUntil =
        conv.participantA === uid ? conv.typingBUntil : conv.typingAUntil;
      if (typeof peerTypingUntil === 'number' && peerTypingUntil > now) {
        if (earliestFutureExpiry === null || peerTypingUntil < earliestFutureExpiry) {
          earliestFutureExpiry = peerTypingUntil;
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

  const effectiveTypingByAccount = useMemo(() => {
    const merged: Record<string, string | null> = { ...typingByAccount };
    if (!currentUser) return merged;
    const now = Math.max(Date.now(), typingClockMs);

    for (const conv of conversations) {
      const isA = conv.participantA === currentUser.uid;
      const peerUid = isA ? conv.participantB : conv.participantA;
      const peerTypingUntil = isA ? conv.typingBUntil : conv.typingAUntil;
      if (typeof peerTypingUntil === 'number' && peerTypingUntil > now) {
        merged[peerUid] = currentUser.uid;
      }
    }
    return merged;
  }, [typingByAccount, conversations, currentUser, typingClockMs]);

  const activeConversationMessages = useMemo(() => {
    if (!currentUser || !activePeer) return [];
    const convId = makeConversationId(currentUser.uid, activePeer.uid);
    return decryptedMessages.filter((m) => m.conversationId === convId);
  }, [decryptedMessages, currentUser, activePeer]);

  const activeGroupMessages = useMemo(() => {
    if (!activeGroup) return [];
    return decryptedGroupMessages.filter((m) => m.groupId === activeGroup.id);
  }, [decryptedGroupMessages, activeGroup]);

  const activeGroupTypingNames = useMemo(() => {
    if (!activeGroup) return [];
    const map = groupTypingByGroup[activeGroup.id] || {};
    const now = Date.now();
    return Object.values(map)
      .filter((entry) => entry.until > now)
      .map((entry) => entry.name);
  }, [groupTypingByGroup, activeGroup]);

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

  const handleSignOut = async () => {
    clearDerivedKeyCache();
    clearDecryptedAttachmentCache();
    aesKeyCacheRef.current.clear();
    importedKeysRef.current.clear();
    realtimeClient.setAccount(null);
    await signOut(auth);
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
      void updateUserChatTheme(currentUser.uid, privateSettings, toFirestoreThemeId(themeId));
    }
  };

  const handleSelectPeer = (peerId: string) => {
    setSelectedGroupId('');
    setSelectedPeerId(peerId);
    setUnreadByPeer((prev) => {
      if (!prev[peerId]) return prev;
      const copy = { ...prev };
      delete copy[peerId];
      return copy;
    });
  };

  const handleSelectGroup = (groupId: string) => {
    setSelectedPeerId('');
    setSelectedGroupId(groupId);
  };

  const handleStartChatFromDirectory = (peer: UserPublicProfile) => {
    setExtraPeers((prev) => (prev.some((p) => p.uid === peer.uid) ? prev : [peer, ...prev]));
    handleSelectPeer(peer.uid);
    setSidebarTab('chats');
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
    setExtraPeers((prev) =>
      prev.some((p) => p.uid === targetPeer.uid) ? prev : [targetPeer, ...prev]
    );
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
      calleeId: targetPeer.uid,
      participantIds: [currentUser.uid, targetPeer.uid],
      mode,
      relayOnly: privateSettings.relayOnlyMode,
    });
  };

  const handleRequestGroupCallStart = async (mode: 'audio' | 'video', grp: GroupDoc) => {
    if (!currentUser || !privateSettings) return;
    const otherMembers = grp.memberIds.filter((id) => id !== currentUser.uid);
    if (otherMembers.length === 0) {
      toast.error('Add at least one member to start a group call');
      return;
    }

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
      calleeId: otherMembers[0],
      participantIds: grp.memberIds.slice(0, 12),
      isGroupCall: true,
      groupId: grp.id,
      groupName: grp.name,
      mode,
      relayOnly: privateSettings.relayOnlyMode,
    });
  };

  const handleRequestCallAccept = async (callId: string) => {
    if (!activeCall || !currentUser) return;
    const { checkMediaPermissionStatus } = await import('./lib/callTransport');
    const perm = await checkMediaPermissionStatus();
    const needsPrompt =
      (activeCall.mode === 'video' &&
        (perm.camera !== 'granted' || perm.microphone !== 'granted')) ||
      (activeCall.mode === 'audio' && perm.microphone !== 'granted');

    if (needsPrompt) {
      setMediaPrompt({ mode: activeCall.mode, purpose: 'accept-call', callId });
      return;
    }

    await acceptCallSessionDoc(callId, currentUser.uid);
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

    if (pending.purpose === 'start-call' && currentUser && privateSettings) {
      const targetUid = pending.peerUid || activePeer?.uid;
      if (targetUid) {
        await startCallSessionDoc({
          callerId: currentUser.uid,
          calleeId: targetUid,
          participantIds: [currentUser.uid, targetUid],
          mode: selection.grantedMode,
          relayOnly: privateSettings.relayOnlyMode,
        });
      }
    } else if (
      pending.purpose === 'start-group-call' &&
      pending.group &&
      currentUser &&
      privateSettings
    ) {
      const others = pending.group.memberIds.filter((id) => id !== currentUser.uid);
      if (others.length > 0) {
        await startCallSessionDoc({
          callerId: currentUser.uid,
          calleeId: others[0],
          participantIds: pending.group.memberIds.slice(0, 12),
          isGroupCall: true,
          groupId: pending.group.id,
          groupName: pending.group.name,
          mode: selection.grantedMode,
          relayOnly: privateSettings.relayOnlyMode,
        });
      }
    } else if (pending.purpose === 'accept-call' && pending.callId && currentUser) {
      await acceptCallSessionDoc(pending.callId, currentUser.uid);
    }
  };

  const copyMyId = async () => {
    if (!currentUser) return;
    try {
      await navigator.clipboard.writeText(currentUser.uid);
      toast.success('Your AirHub ID copied');
    } catch {
      toast.error('Unable to copy ID');
    }
  };

  if (!authReady || (firebaseUser && (!profileLoaded || !privateLoaded))) {
    return (
      <>
        <div className="min-h-screen grid place-items-center bg-background text-muted-foreground text-sm">
          Loading…
        </div>
        <Toaster richColors position="top-center" />
      </>
    );
  }

  if (!firebaseUser || !currentUser || !privateSettings) {
    return (
      <>
        <AuthScreen
          firebaseUser={firebaseUser}
          onGoogleSignIn={handleGoogleSignIn}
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

  const hasActiveRoom = Boolean(activePeer || activeGroup);

  return (
    <div className="h-[100dvh] flex bg-background text-foreground overflow-hidden">
      {/* Sidebar */}
      <aside
        className={`${
          hasActiveRoom ? 'hidden md:flex' : 'flex'
        } w-full md:w-[368px] border-r border-border flex-col bg-card shrink-0`}
      >
        <header className="px-3.5 py-3.5 border-b border-border/70 liquid-glass flex items-center gap-2.5 pt-safe">
          <Avatar className="w-10 h-10 ring-2 ring-primary/30 shrink-0">
            {currentUser.avatarUrl && (
              <AvatarImage src={currentUser.avatarUrl} alt={currentUser.displayName} />
            )}
            <AvatarFallback
              className="text-white font-semibold"
              style={{ backgroundColor: currentUser.accentColor }}
            >
              {currentUser.displayName.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>

          <div className="flex-1 min-w-0">
            <div className="font-semibold truncate flex items-center gap-1.5">
              <span className="truncate">{currentUser.displayName}</span>
              <VerifiedBadge
                tier={currentUser.verifiedBadge}
                perks={currentUser.badgePerks}
                size="sm"
                interactive
              />
            </div>
            <button
              type="button"
              onClick={() => void copyMyId()}
              className="text-xs text-muted-foreground hover:text-primary flex items-center gap-1 cursor-pointer"
            >
              <Copy className="w-3 h-3" /> Copy my ID
            </button>
          </div>

          <Button
            size="icon"
            variant="ghost"
            className="h-10 w-10 shrink-0"
            onClick={() => setGlobalSearchOpen(true)}
            title="Global account & community search"
          >
            <Search className="w-4 h-4" />
          </Button>

          {isSuperAdmin && (
            <Button
              size="icon"
              variant="ghost"
              className="h-10 w-10 shrink-0 text-amber-500 hover:bg-amber-500/15"
              onClick={() => setAdminOpen(true)}
              title="Super Admin Console"
            >
              <Crown className="w-4 h-4" />
            </Button>
          )}

          <PWAInstallButton compact />

          <Suspense
            fallback={
              <Button size="icon" variant="ghost" className="h-10 w-10 shrink-0" title="Settings">
                <Settings className="w-4 h-4" />
              </Button>
            }
          >
            <SettingsDialog
              me={currentUser}
              privateSettings={privateSettings}
              activeTheme={activeChatTheme}
              hasLocalPrivateKey={Boolean(myPrivateKey)}
              open={settingsOpen}
              onOpenChange={setSettingsOpen}
              onThemeChange={handleChangeChatTheme}
              onOpenMediaPermissions={() =>
                setMediaPrompt({ mode: 'video', purpose: 'test-devices' })
              }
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
              trigger={
                <Button size="icon" variant="ghost" className="h-10 w-10 shrink-0" title="Settings">
                  <Settings className="w-4 h-4" />
                </Button>
              }
            />
          </Suspense>

          <Button
            size="icon"
            variant="ghost"
            className="h-10 w-10 shrink-0"
            onClick={() => void handleSignOut()}
            title="Sign out"
          >
            <LogOut className="w-4 h-4" />
          </Button>
        </header>

        {/* Global Search Quick Bar */}
        <div className="px-3 pt-3">
          <button
            type="button"
            onClick={() => setGlobalSearchOpen(true)}
            className="w-full min-h-[42px] rounded-xl liquid-glass-card px-3 text-xs text-muted-foreground hover:text-foreground flex items-center gap-2 cursor-pointer transition-colors"
          >
            <Globe className="w-4 h-4 text-primary shrink-0" />
            <span className="truncate flex-1 text-left">
              Search global accounts, skills, or communities…
            </span>
          </button>
        </div>

        <Tabs
          value={sidebarTab}
          onValueChange={(v) => setSidebarTab(v as 'chats' | 'friends')}
          className="flex-1 flex flex-col min-h-0"
        >
          <TabsList className="m-3 grid grid-cols-2">
            <TabsTrigger value="chats">
              <MessageCircle className="w-4 h-4 mr-2" />
              Chats
            </TabsTrigger>
            <TabsTrigger value="friends">
              <UserPlus className="w-4 h-4 mr-2" />
              Directory
            </TabsTrigger>
          </TabsList>

          <TabsContent value="chats" className="flex-1 min-h-0 m-0">
            <ChatList
              me={currentUser}
              contacts={contacts}
              conversations={conversations}
              messages={decryptedMessages}
              groups={joinedGroups}
              onlineAccounts={onlineAccounts}
              typingByAccount={effectiveTypingByAccount}
              unreadByPeer={unreadByPeer}
              blockedUids={blockedUids}
              activePeerId={activePeer?.uid || ''}
              activeGroupId={activeGroup?.id || ''}
              onSelect={handleSelectPeer}
              onSelectGroup={handleSelectGroup}
              onCreateGroup={() => setGroupCreateOpen(true)}
            />
          </TabsContent>

          <TabsContent value="friends" className="flex-1 min-h-0 m-0 overflow-y-auto scrollbar-thin">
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
          </TabsContent>
        </Tabs>

        {/* Thumb-friendly Mobile Bottom Navigation Bar */}
        <nav className="md:hidden border-t border-border/70 liquid-glass px-2 py-1.5 pb-safe flex items-center justify-around gap-1">
          <button
            type="button"
            onClick={() => setSidebarTab('chats')}
            className={`min-h-[46px] flex-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
              sidebarTab === 'chats' ? 'text-primary bg-primary/10' : 'text-muted-foreground'
            }`}
          >
            <MessageCircle className="w-4 h-4" />
            <span>Chats</span>
          </button>
          <button
            type="button"
            onClick={() => setGlobalSearchOpen(true)}
            className="min-h-[46px] flex-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <Search className="w-4 h-4" />
            <span>Search</span>
          </button>
          <button
            type="button"
            onClick={() => setGroupCreateOpen(true)}
            className="min-h-[46px] flex-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <Users className="w-4 h-4" />
            <span>New Group</span>
          </button>
          <button
            type="button"
            onClick={() => setSidebarTab('friends')}
            className={`min-h-[46px] flex-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
              sidebarTab === 'friends' ? 'text-primary bg-primary/10' : 'text-muted-foreground'
            }`}
          >
            <UserPlus className="w-4 h-4" />
            <span>Directory</span>
          </button>
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => setAdminOpen(true)}
              className="min-h-[46px] flex-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-amber-500 hover:bg-amber-500/10 cursor-pointer"
            >
              <Crown className="w-4 h-4" />
              <span>Admin</span>
            </button>
          )}
        </nav>

        <footer className="hidden md:flex p-3 border-t border-border text-[11px] text-muted-foreground items-center gap-1.5 justify-center">
          <Lock className="w-3 h-3" /> End-to-end encrypted · Liquid Mesh
        </footer>
      </aside>

      {/* Main Chat / Group Panel */}
      <main
        className={`${
          hasActiveRoom ? 'flex' : 'hidden md:flex'
        } flex-1 flex-col min-w-0 h-full overflow-hidden`}
      >
        <div className="flex flex-1 min-h-0 overflow-hidden">
          {activePeer ? (
            <>
              <ChatView
                key={activePeer.uid}
                currentUser={currentUser}
                peer={activePeer}
                messages={activeConversationMessages}
                myPrivateKey={myPrivateKey}
                conversationAesKey={activeConversationKey}
                chatTheme={activeChatTheme}
                isPeerOnline={onlineAccounts.includes(activePeer.uid)}
                isPeerTyping={effectiveTypingByAccount[activePeer.uid] === currentUser.uid}
                showInfoDrawer={showInfoDrawer}
                onToggleInfoDrawer={() => setShowInfoDrawer((v) => !v)}
                onBack={() => setSelectedPeerId('')}
                onOptimisticMessage={handleOptimisticMessage}
                onLocalAttachmentProgress={handleLocalAttachmentProgress}
                onLocalAttachmentError={handleLocalAttachmentError}
                onStartCall={(mode) => void handleRequestCallStart(mode, activePeer)}
              />

              {showInfoDrawer && (
                <Suspense fallback={null}>
                  <ContactInfoDrawer
                    contact={activePeer}
                    messages={activeConversationMessages}
                    isOnline={onlineAccounts.includes(activePeer.uid)}
                    onStartCall={(mode) => void handleRequestCallStart(mode, activePeer)}
                    onClose={() => setShowInfoDrawer(false)}
                  />
                </Suspense>
              )}
            </>
          ) : activeGroup ? (
            <Suspense
              fallback={
                <div className="flex-1 grid place-items-center text-sm text-muted-foreground">
                  Loading group…
                </div>
              }
            >
              <GroupChatView
                key={activeGroup.id}
                currentUser={currentUser}
                group={activeGroup}
                messages={activeGroupMessages}
                groupAesKey={activeGroupAesKey}
                chatTheme={activeChatTheme}
                allUsers={mergedProfiles}
                typingNames={activeGroupTypingNames}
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
          ) : (
            <div className="flex-1 grid place-items-center text-center p-8">
              <div className="max-w-md space-y-5">
                <div className="w-20 h-20 rounded-3xl gradient-brand mx-auto grid place-items-center shadow-xl shadow-primary/20 shimmer-sweep">
                  <MessageCircle className="w-10 h-10 text-primary-foreground" />
                </div>
                <div>
                  <h2 className="text-2xl font-bold">Welcome to AirHub</h2>
                  <p className="text-muted-foreground mt-2 text-sm">
                    Select a chat, discover professionals worldwide, or launch an encrypted group &amp; multi-device video call.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-12 rounded-2xl liquid-glass-card shimmer-sweep"
                    onClick={() => setGlobalSearchOpen(true)}
                  >
                    <Globe className="w-4 h-4 text-primary mr-2" />
                    Global Search
                  </Button>
                  <Button
                    type="button"
                    className="h-12 rounded-2xl gradient-brand text-primary-foreground shimmer-sweep"
                    onClick={() => setGroupCreateOpen(true)}
                  >
                    <Users className="w-4 h-4 mr-2" />
                    New Group
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>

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
              setSidebarTab('chats');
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
              setSidebarTab('chats');
            }}
          />
        </Suspense>
      )}

      {/* Super Admin Console — strictly gated to mahmudnil48@gmail.com */}
      {isSuperAdmin && adminOpen && (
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
            initialAudioId={selectedMediaDevices.audioDeviceId}
            initialVideoId={selectedMediaDevices.videoDeviceId}
            actionLabel={
              mediaPrompt.purpose === 'start-call' || mediaPrompt.purpose === 'start-group-call'
                ? 'Start Call'
                : mediaPrompt.purpose === 'accept-call'
                ? 'Join Call'
                : 'Save Device Choice'
            }
            onConfirm={(sel) => void handleConfirmMediaPermissions(sel)}
            onCancel={() => setMediaPrompt(null)}
          />
        </Suspense>
      )}

      {/* Active / Incoming Native Audio/Video Multi-Peer Call */}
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
            onAccept={(id) => void handleRequestCallAccept(id)}
            onHangup={(c) => void leaveMultiCallSessionDoc(c, currentUser.uid)}
          />
        </Suspense>
      )}

      <OfflineIndicator />
      <Toaster richColors position="top-center" />
    </div>
  );
}

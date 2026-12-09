import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Camera,
  Check,
  CheckCheck,
  CheckSquare,
  ChevronDown,
  Copy,
  FileText,
  FileUp,
  Forward,
  Headphones,
  Image as ImageIcon,
  Info,
  Loader2,
  MapPin,
  Mic,
  MoreVertical,
  Pencil,
  Pin,
  PinOff,
  Reply,
  Send,
  ShieldAlert,
  SmilePlus,
  Square,
  Trash2,
  UserCheck,
  UserSquare2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import {
  ConversationDoc,
  DecryptedMessage,
  GroupDoc,
  ReplyQuote,
  UserPublicProfile,
} from '../types/chat';
import { AirHubThemeId } from '../lib/chatThemes';
import { formatAppError, makeConversationId } from '../lib/firebase';
import { encodeGifMessage, formatMessagePreviewText, GifItem, parseGifMessage } from '../lib/gifLibrary';
import { isJumboEmojiOnly } from '../lib/iosEmoji';
import { loadNotificationPrefs } from '../lib/notificationEngine';
import { playMessageSentChime, unlockAudioEngine } from '../lib/ringtoneEngine';
import {
  deleteConversationMessage,
  editConversationMessage,
  getConversationAccessState,
  realtimeClient,
  respondToConversationRequest,
  sendConversationRequest,
  sendEncryptedAttachmentWithProgress,
  sendEncryptedTextMessage,
  sendTypingStateFirestore,
  toggleConversationMessageReaction,
  toggleConversationPin,
} from '../lib/realtimeClient';
import { AttachmentCard, formatBytes } from './AttachmentCard';
import { DeleteMessagesConfirmDialog } from './DeleteMessagesConfirmDialog';
import { ExpressionTray } from './ExpressionTray';
import { ForwardMessageModal } from './ForwardMessageModal';
import { GifMessageBubble } from './GifMessageBubble';
import { RichEmojiComposer, RichEmojiComposerHandle } from './RichEmojiComposer';
import { IosEmojiImg, RichEmojiText } from './RichEmojiText';
import { SwipeableMessageRow } from './SwipeableMessageRow';
import { VerifiedBadge } from './VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import {
  AnimatedMicWaveIcon,
  AnimatedPaperclipIcon,
  AnimatedPhoneRingIcon,
  AnimatedSendPlaneIcon,
  AnimatedShieldLockIcon,
  AnimatedSmileSparkIcon,
  AnimatedVideoCamIcon,
} from './ui/AnimatedIcons';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';
import { VerticalReelTransition, VrtStatusItem } from './ui/VerticalReelTransition';
import { useVrtPrefs } from '../lib/vrtPrefs';

interface ChatViewProps {
  currentUser: UserPublicProfile;
  peer: UserPublicProfile;
  conversation?: ConversationDoc;
  messages: DecryptedMessage[];
  myPrivateKey: CryptoKey | null;
  conversationAesKey: CryptoKey | null;
  chatTheme: AirHubThemeId;
  isPeerOnline: boolean;
  isPeerTyping: boolean;
  peerActivity?: 'idle' | 'typing' | 'recording';
  showInfoDrawer: boolean;
  contacts?: UserPublicProfile[];
  groups?: GroupDoc[];
  onToggleInfoDrawer: () => void;
  onBack: () => void;
  onOptimisticMessage: (msg: DecryptedMessage) => void;
  onLocalAttachmentProgress: (
    messageId: string,
    progress: number,
    bytesTransferred: number,
    speedBps: number
  ) => void;
  onLocalAttachmentError: (messageId: string, errorMessage: string) => void;
  onStartCall: (mode: 'audio' | 'video') => void;
}

function formatDateBadge(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

export const ChatView: React.FC<ChatViewProps> = ({
  currentUser,
  peer,
  conversation,
  messages,
  myPrivateKey,
  conversationAesKey,
  chatTheme,
  isPeerOnline,
  isPeerTyping,
  peerActivity = 'idle',
  showInfoDrawer,
  contacts = [],
  groups = [],
  onToggleInfoDrawer,
  onBack,
  onOptimisticMessage,
  onLocalAttachmentProgress,
  onLocalAttachmentError,
  onStartCall,
}) => {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [lightbox, setLightbox] = useState<{ url: string; fileName: string } | null>(null);
  const [attachSheetOpen, setAttachSheetOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [replyingTo, setReplyingTo] = useState<ReplyQuote | null>(null);
  const [editingMsg, setEditingMsg] = useState<DecryptedMessage | null>(null);
  const [forwardMsg, setForwardMsg] = useState<DecryptedMessage | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [actionMessageId, setActionMessageId] = useState<string | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [batchDeleting, setBatchDeleting] = useState(false);
  const [batchDeletedCount, setBatchDeletedCount] = useState(0);

  const [pollOpen, setPollOpen] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptA, setPollOptA] = useState('');
  const [pollOptB, setPollOptB] = useState('');

  const [contactShareOpen, setContactShareOpen] = useState(false);
  const [sendingRequest, setSendingRequest] = useState(false);
  const [respondingRequest, setRespondingRequest] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<RichEmojiComposerHandle | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const cancelledRecordingRef = useRef<boolean>(false);
  const unmountedRef = useRef<boolean>(false);
  const recordedChunksRef = useRef<Blob[]>([]);
  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const typingStopTimerRef = useRef<number | null>(null);
  const recordingHeartbeatRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const lastTypingEmitRef = useRef<number>(0);
  const lastFirestoreTypingAtRef = useRef<number>(0);

  const effectiveActivity: 'idle' | 'typing' | 'recording' =
    peerActivity !== 'idle' ? peerActivity : isPeerTyping ? 'typing' : 'idle';
  const vrtPrefs = useVrtPrefs(currentUser.uid);

  const peerPresenceReelItems = useMemo<VrtStatusItem[]>(() => {
    const items: VrtStatusItem[] = [];
    if (isPeerOnline) {
      items.push({
        id: 'peer-active',
        dotTone: 'green',
        text: 'Active',
        textClassName: 'text-emerald-600 dark:text-emerald-400 font-medium',
      });
    } else {
      items.push({
        id: 'peer-offline',
        dotTone: 'red',
        text: 'Currently Offline',
        textClassName: 'text-muted-foreground',
      });
    }

    if (peer.availability === 'busy') {
      items.push({
        id: 'peer-busy',
        dotTone: 'red',
        text: 'Busy',
        textClassName: 'text-rose-500 dark:text-rose-400 font-medium',
      });
    } else if (peer.availability === 'in-call') {
      items.push({
        id: 'peer-in-call',
        dotTone: 'amber',
        text: 'In a call',
        textClassName: 'text-amber-600 dark:text-amber-400 font-medium',
      });
    } else if (peer.availability === 'away') {
      items.push({
        id: 'peer-away',
        dotTone: 'amber',
        text: 'Away',
        textClassName: 'text-amber-600 dark:text-amber-400 font-medium',
      });
    } else if (isPeerOnline) {
      items.push({
        id: 'peer-available',
        dotTone: 'green',
        text: 'Available to chat',
      });
    }

    if (!isPeerOnline) {
      items.push({
        id: 'peer-last-seen',
        dotTone: 'slate',
        text: 'Last seen recently',
      });
    }

    items.push({
      id: 'peer-e2ee',
      text: 'End-to-end encrypted',
      badge: <AnimatedShieldLockIcon className="w-3 h-3 text-primary shrink-0" active />,
    });

    return items;
  }, [isPeerOnline, peer.availability]);

  const scrollToBottom = (smooth = true) => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto',
    });
  };

  const scrollToMessage = (messageId: string) => {
    const el = document.getElementById(`msg-${messageId}`);
    if (!el) {
      toast.info('Pinned or replied message is outside current history');
      return;
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedId(messageId);
    if (highlightTimerRef.current) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedId(null);
    }, 1500);
  };

  useEffect(() => {
    scrollToBottom(true);
  }, [messages.length, peer.uid, effectiveActivity]);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      if (typingStopTimerRef.current) {
        window.clearTimeout(typingStopTimerRef.current);
      }
      if (highlightTimerRef.current) {
        window.clearTimeout(highlightTimerRef.current);
      }
      if (recordingHeartbeatRef.current) {
        window.clearInterval(recordingHeartbeatRef.current);
        recordingHeartbeatRef.current = null;
      }
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        cancelledRecordingRef.current = true;
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (recordingStreamRef.current) {
        recordingStreamRef.current.getTracks().forEach((t) => t.stop());
        recordingStreamRef.current = null;
      }
      realtimeClient.send('typing:state', { targetId: null, peerId: peer.uid });
      if (lastFirestoreTypingAtRef.current > 0) {
        lastFirestoreTypingAtRef.current = 0;
        void sendTypingStateFirestore(currentUser.uid, peer.uid, false, 'typing');
        void sendTypingStateFirestore(currentUser.uid, peer.uid, false, 'recording');
      }
    };
  }, [currentUser.uid, peer.uid]);

  const handleType = (val: string) => {
    setText(val);
    if (typingStopTimerRef.current) {
      window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }

    if (val.trim().length > 0) {
      const now = Date.now();
      if (now - lastTypingEmitRef.current > 1000) {
        lastTypingEmitRef.current = now;
        realtimeClient.send('typing:state', {
          targetId: peer.uid,
          peerId: peer.uid,
        });
      }
      if (now - lastFirestoreTypingAtRef.current > 2200) {
        lastFirestoreTypingAtRef.current = now;
        void sendTypingStateFirestore(currentUser.uid, peer.uid, true);
      }
      typingStopTimerRef.current = window.setTimeout(() => {
        lastTypingEmitRef.current = 0;
        realtimeClient.send('typing:state', {
          targetId: null,
          peerId: peer.uid,
        });
        if (lastFirestoreTypingAtRef.current > 0) {
          lastFirestoreTypingAtRef.current = 0;
          void sendTypingStateFirestore(currentUser.uid, peer.uid, false);
        }
      }, 2800);
    } else {
      lastTypingEmitRef.current = 0;
      realtimeClient.send('typing:state', {
        targetId: null,
        peerId: peer.uid,
      });
      if (lastFirestoreTypingAtRef.current > 0) {
        lastFirestoreTypingAtRef.current = 0;
        void sendTypingStateFirestore(currentUser.uid, peer.uid, false);
      }
    }
  };

  const sendDirectText = async (body: string, activeReply: ReplyQuote | null = replyingTo) => {
    const t = body.trim();
    if (!t || sending || !myPrivateKey) return false;
    unlockAudioEngine();
    setSending(true);
    try {
      await sendEncryptedTextMessage({
        myUid: currentUser.uid,
        myDisplayName: currentUser.displayName,
        myPublicKeyX: currentUser.publicKeyJwk?.x,
        peer,
        myPrivateKey,
        text: t,
        replyTo: activeReply || undefined,
      });
      setReplyingTo(null);
      playMessageSentChime(loadNotificationPrefs(currentUser.uid).soundEnabled);
      return true;
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to send message'));
      return false;
    } finally {
      setSending(false);
    }
  };

  const send = async () => {
    const t = text.trim();
    if (!t || sending || !myPrivateKey) return;

    if (editingMsg) {
      const target = editingMsg;
      setSending(true);
      setText('');
      setEditingMsg(null);
      setEmojiOpen(false);
      setAttachSheetOpen(false);
      try {
        await editConversationMessage({
          myUid: currentUser.uid,
          myPublicKeyX: currentUser.publicKeyJwk?.x,
          peer,
          myPrivateKey,
          messageId: target.id,
          nextText: t,
          replyTo: target.replyTo,
        });
        toast.success('Message updated');
      } catch (err) {
        toast.error(formatAppError(err, 'Unable to update message'));
        setText(t);
        setEditingMsg(target);
      } finally {
        setSending(false);
      }
      return;
    }

    const activeReply = replyingTo;
    setText('');
    setEmojiOpen(false);
    setAttachSheetOpen(false);
    if (typingStopTimerRef.current) {
      window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    lastTypingEmitRef.current = 0;
    lastFirestoreTypingAtRef.current = 0;
    realtimeClient.send('typing:state', { targetId: null, peerId: peer.uid });
    const ok = await sendDirectText(t, activeReply);
    if (!ok) setText(t);
  };

  const sendFile = async (file: File) => {
    if (!myPrivateKey) {
      toast.error('Local encryption key is unavailable.');
      return;
    }
    setAttachSheetOpen(false);
    const caption = text.trim();
    const activeReply = replyingTo;
    if (caption) setText('');
    if (activeReply) setReplyingTo(null);
    const controller = new AbortController();
    let activeAttachmentId = '';

    try {
      await sendEncryptedAttachmentWithProgress({
        file,
        myUid: currentUser.uid,
        myPublicKeyX: currentUser.publicKeyJwk?.x,
        peer,
        myPrivateKey,
        caption,
        replyTo: activeReply || undefined,
        signal: controller.signal,
        onOptimisticStart: (pendingMsg) => {
          activeAttachmentId = pendingMsg.attachment?.id || '';
          if (activeAttachmentId) {
            abortControllersRef.current.set(activeAttachmentId, controller);
          }
          onOptimisticMessage(pendingMsg);
        },
        onLocalProgress: (messageId, pct, bytes, speedBps) => {
          onLocalAttachmentProgress(messageId, pct, bytes, speedBps);
        },
        onLocalError: (messageId, errorMessage) => {
          onLocalAttachmentError(messageId, errorMessage);
        },
      });
      playMessageSentChime(loadNotificationPrefs(currentUser.uid).soundEnabled);
    } catch (err) {
      const msg = formatAppError(err, 'Upload failed');
      if (msg === 'Transfer cancelled') {
        toast.info('Upload cancelled & discarded');
      } else {
        toast.error(msg);
      }
    } finally {
      if (activeAttachmentId) {
        abortControllersRef.current.delete(activeAttachmentId);
      }
    }
  };

  const handleCancelUpload = async (attachmentId: string, message?: DecryptedMessage) => {
    const controller = abortControllersRef.current.get(attachmentId);
    if (controller) {
      controller.abort();
      abortControllersRef.current.delete(attachmentId);
      return;
    }
    if (message && message.senderId === currentUser.uid) {
      const convId = message.conversationId || makeConversationId(currentUser.uid, peer.uid);
      onLocalAttachmentError(message.id, 'Transfer cancelled');
      try {
        await deleteConversationMessage(convId, message.id);
        toast.info('Attachment transfer discarded');
      } catch (err) {
        toast.error(formatAppError(err, 'Unable to discard attachment'));
      }
    }
  };

  const emitRecordingPulse = (active: boolean) => {
    realtimeClient.send('typing:state', {
      targetId: active ? peer.uid : null,
      peerId: peer.uid,
      activity: 'recording',
    });
    lastFirestoreTypingAtRef.current = active ? Date.now() : 0;
    void sendTypingStateFirestore(currentUser.uid, peer.uid, active, 'recording');
  };

  const startRecording = async () => {
    setAttachSheetOpen(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (unmountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const rec = new MediaRecorder(stream);
      recordingStreamRef.current = stream;
      cancelledRecordingRef.current = false;
      recordedChunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) recordedChunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        if (recordingHeartbeatRef.current) {
          window.clearInterval(recordingHeartbeatRef.current);
          recordingHeartbeatRef.current = null;
        }
        emitRecordingPulse(false);
        stream.getTracks().forEach((t) => t.stop());
        if (recordingStreamRef.current === stream) {
          recordingStreamRef.current = null;
        }
        if (recorderRef.current === rec) {
          recorderRef.current = null;
        }
        if (cancelledRecordingRef.current || unmountedRef.current || recordedChunksRef.current.length === 0) {
          recordedChunksRef.current = [];
          return;
        }
        const blob = new Blob(recordedChunksRef.current, {
          type: rec.mimeType || 'audio/webm',
        });
        recordedChunksRef.current = [];
        const file = new File([blob], `voice-${Date.now()}.webm`, {
          type: blob.type || 'audio/webm',
        });
        await sendFile(file);
      };
      rec.start();
      recorderRef.current = rec;
      setRecording(true);
      emitRecordingPulse(true);
      recordingHeartbeatRef.current = window.setInterval(() => {
        emitRecordingPulse(true);
      }, 2200);
    } catch {
      toast.error('Microphone unavailable');
    }
  };

  const stopRecording = () => {
    cancelledRecordingRef.current = false;
    if (recordingHeartbeatRef.current) {
      window.clearInterval(recordingHeartbeatRef.current);
      recordingHeartbeatRef.current = null;
    }
    emitRecordingPulse(false);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
  };

  const cancelRecording = () => {
    cancelledRecordingRef.current = true;
    recordedChunksRef.current = [];
    if (recordingHeartbeatRef.current) {
      window.clearInterval(recordingHeartbeatRef.current);
      recordingHeartbeatRef.current = null;
    }
    emitRecordingPulse(false);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (recordingStreamRef.current) {
      recordingStreamRef.current.getTracks().forEach((t) => t.stop());
      recordingStreamRef.current = null;
    }
    setRecording(false);
  };

  const handleStartReply = (m: DecryptedMessage) => {
    const snippet = m.attachment
      ? m.attachment.mimeType.startsWith('audio/')
        ? 'Voice message'
        : m.attachment.mimeType.startsWith('image/')
        ? 'Photo'
        : m.attachment.fileName
      : formatMessagePreviewText(m.text);
    setEditingMsg(null);
    setReplyingTo({
      id: m.id,
      senderName: m.senderId === currentUser.uid ? currentUser.displayName : peer.displayName,
      snippet: snippet.slice(0, 140),
    });
    setActionMessageId(null);
    composerRef.current?.focus();
  };

  const handleStartEdit = (m: DecryptedMessage) => {
    setReplyingTo(null);
    setEditingMsg(m);
    setText(m.text);
    setActionMessageId(null);
    composerRef.current?.focus();
  };

  const handleTogglePin = async (m: DecryptedMessage) => {
    setActionMessageId(null);
    const isPinned = conversation?.pinnedMessageId === m.id;
    const preview = m.attachment
      ? m.attachment.fileName
      : formatMessagePreviewText(m.text);
    try {
      await toggleConversationPin({
        myUid: currentUser.uid,
        peerUid: peer.uid,
        messageId: isPinned ? null : m.id,
        preview: isPinned ? undefined : preview,
      });
      toast.success(isPinned ? 'Message unpinned' : 'Message pinned to chat');
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to update pin'));
    }
  };

  const handleToggleReaction = async (m: DecryptedMessage, emoji: string) => {
    setActionMessageId(null);
    try {
      await toggleConversationMessageReaction(
        m.conversationId || makeConversationId(currentUser.uid, peer.uid),
        m.id,
        currentUser.uid,
        emoji,
        m.reactions?.[currentUser.uid]
      );
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to react'));
    }
  };

  const handleDeleteMessage = async (m: DecryptedMessage) => {
    setActionMessageId(null);
    const convId = m.conversationId || makeConversationId(currentUser.uid, peer.uid);
    const remaining = messages.filter((x) => x.id !== m.id);
    const latestRemaining = remaining[remaining.length - 1];
    const nextPreview = latestRemaining
      ? latestRemaining.attachment
        ? `[${latestRemaining.attachment.fileName}]`
        : 'Encrypted message'
      : 'Conversation cleared';
    try {
      onLocalAttachmentError(m.id, 'Transfer cancelled');
      await deleteConversationMessage(convId, m.id, nextPreview);
      toast.success('Message deleted');
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to delete message'));
    }
  };

  useEffect(() => {
    setSelectionMode(false);
    setSelectedIds([]);
    setConfirmDeleteOpen(false);
    setBatchDeleting(false);
    setBatchDeletedCount(0);
  }, [peer.uid]);

  const deletableMessages = useMemo(
    () => messages.filter((m) => m.senderId === currentUser.uid && !m.id.startsWith('pending_')),
    [messages, currentUser.uid]
  );

  const deletableFileMessages = useMemo(
    () => deletableMessages.filter((m) => Boolean(m.attachment)),
    [deletableMessages]
  );

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const selectedMessages = useMemo(
    () => deletableMessages.filter((m) => selectedSet.has(m.id)),
    [deletableMessages, selectedSet]
  );

  const selectedAttachmentStats = useMemo(() => {
    let count = 0;
    let bytes = 0;
    for (const m of selectedMessages) {
      if (m.attachment) {
        count += 1;
        bytes += m.attachment.totalBytes || 0;
      }
    }
    return { count, bytes };
  }, [selectedMessages]);

  const enterSelectionMode = (initialMessageId?: string) => {
    setMenuOpen(false);
    setActionMessageId(null);
    setSelectionMode(true);
    setSelectedIds(initialMessageId ? [initialMessageId] : []);
  };

  const exitSelectionMode = () => {
    if (batchDeleting) return;
    setSelectionMode(false);
    setSelectedIds([]);
    setConfirmDeleteOpen(false);
  };

  const toggleSelectMessage = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleBatchDeleteConfirm = async () => {
    if (selectedMessages.length === 0 || batchDeleting) return;
    setBatchDeleting(true);
    setBatchDeletedCount(0);
    const convId = makeConversationId(currentUser.uid, peer.uid);
    const targets = [...selectedMessages];
    const targetIds = new Set(targets.map((m) => m.id));
    const remaining = messages.filter((m) => !targetIds.has(m.id));
    const latestRemaining = remaining[remaining.length - 1];
    const nextPreview = latestRemaining
      ? latestRemaining.attachment
        ? `[${latestRemaining.attachment.fileName}]`
        : 'Encrypted message'
      : 'Conversation cleared';

    let failedCount = 0;
    let completed = 0;

    for (let i = 0; i < targets.length; i += 4) {
      const batch = targets.slice(i, i + 4);
      await Promise.all(
        batch.map(async (m, batchIdx) => {
          const isFinalItem = i + batchIdx === targets.length - 1;
          if (m.attachment?.id) {
            const ctrl = abortControllersRef.current.get(m.attachment.id);
            if (ctrl) {
              ctrl.abort();
              abortControllersRef.current.delete(m.attachment.id);
            }
          }
          onLocalAttachmentError(m.id, 'Transfer cancelled');
          try {
            await deleteConversationMessage(
              convId,
              m.id,
              isFinalItem ? nextPreview : undefined
            );
          } catch {
            failedCount += 1;
          } finally {
            completed += 1;
            setBatchDeletedCount(completed);
          }
        })
      );
    }

    setBatchDeleting(false);
    setConfirmDeleteOpen(false);
    setSelectionMode(false);
    setSelectedIds([]);

    const deletedOk = targets.length - failedCount;
    if (failedCount === 0) {
      toast.success(
        deletedOk === 1 ? 'Deleted 1 message' : `Deleted ${deletedOk} messages`
      );
    } else {
      toast.error(
        `Deleted ${deletedOk} of ${targets.length} messages (${failedCount} failed)`
      );
    }
  };

  const handleShareLocation = () => {
    setAttachSheetOpen(false);
    if (!navigator.geolocation) {
      toast.error('Location is unavailable on this device');
      return;
    }
    toast.info('Reading current coordinates…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(5);
        const lng = pos.coords.longitude.toFixed(5);
        void sendDirectText(`📍 Shared Location: https://maps.google.com/?q=${lat},${lng}`);
      },
      () => {
        toast.error('Location permission denied');
      },
      { timeout: 8000 }
    );
  };

  const handleSendPoll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pollQuestion.trim()) return;
    const opts = [pollOptA.trim() || 'Yes', pollOptB.trim() || 'No'];
    const msg = `📊 Poll: ${pollQuestion.trim()}\n• 1) ${opts[0]}\n• 2) ${opts[1]}`;
    const ok = await sendDirectText(msg);
    if (ok) {
      setPollOpen(false);
      setPollQuestion('');
      setPollOptA('');
      setPollOptB('');
    }
  };

  const noKey = !myPrivateKey || !peer.publicKeyJwk;
  const access = useMemo(
    () =>
      getConversationAccessState(
        conversation,
        currentUser.uid,
        Boolean(currentUser.isGuest),
        peer
      ),
    [conversation, currentUser.uid, currentUser.isGuest, peer]
  );
  const canCallPeer = !noKey && access.canCall;

  const handleSendRequest = async () => {
    setSendingRequest(true);
    try {
      await sendConversationRequest(currentUser, peer);
      toast.success(`Message request sent to ${peer.displayName}`);
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to send message request'));
    } finally {
      setSendingRequest(false);
    }
  };

  const handleRespondRequest = async (decision: 'accepted' | 'declined') => {
    setRespondingRequest(true);
    try {
      await respondToConversationRequest(currentUser.uid, peer.uid, decision);
      toast.success(
        decision === 'accepted'
          ? `${peer.displayName} is now a verified contact`
          : 'Message request declined'
      );
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to update request'));
    } finally {
      setRespondingRequest(false);
    }
  };

  const groupedDates = useMemo(() => {
    let lastDay = '';
    return messages.map((m, idx) => {
      const day = new Date(m.createdAtMs).toDateString();
      const showDate = day !== lastDay;
      lastDay = day;
      const prev = messages[idx - 1];
      const isContinuation = !showDate && prev && prev.senderId === m.senderId;
      return { m, showDate, isContinuation };
    });
  }, [messages]);

  return (
    <div
      data-chat-theme={chatTheme}
      className="relative flex-1 flex flex-col min-w-0 chat-surface h-full overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        if (access.canSendMessages) setDragActive(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragActive(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        if (!access.canSendMessages) {
          toast.info('Send a message request and wait for acceptance first.');
          return;
        }
        const files = Array.from(e.dataTransfer.files || []);
        for (const f of files) void sendFile(f);
      }}
    >
      {/* Subtle WhatsApp Doodle Wallpaper Overlay */}
      <div className="chat-doodle-bg" />

      {/* Top AirHub Glass Header */}
      <header className="relative z-20 w-full max-w-full min-w-0 px-2 sm:px-4 py-2 border-b border-border/80 airhub-glass-header flex items-center gap-1 sm:gap-2 text-foreground shrink-0 pt-safe">
        <Button
          size="icon"
          variant="ghost"
          className="md:hidden h-9 w-9 rounded-full shrink-0"
          onClick={onBack}
          aria-label="Back to chats"
        >
          <ArrowLeft className="w-5 h-5" />
        </Button>

        <div className="flex items-center gap-2 sm:gap-2.5 flex-1 min-w-0 rounded-xl py-1 pr-1.5 hover:bg-secondary/50 transition-colors">
          <button
            type="button"
            onClick={onToggleInfoDrawer}
            className="shrink-0 cursor-pointer rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`View ${peer.displayName} contact info`}
          >
            <Avatar className="w-9 h-9 sm:w-10 sm:h-10">
              {peer.avatarUrl && <AvatarImage src={peer.avatarUrl} alt={peer.displayName} />}
              <AvatarFallback
                className="text-white font-semibold"
                style={{ backgroundColor: peer.accentColor }}
              >
                {peer.displayName.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
          </button>

          <div className="min-w-0 flex-1">
            <div className="font-semibold text-[14.5px] sm:text-[15px] leading-tight flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={onToggleInfoDrawer}
                className="truncate text-left cursor-pointer hover:opacity-85 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
              >
                {peer.displayName}
              </button>
              <VerifiedBadge
                tier={peer.verifiedBadge}
                perks={peer.badgePerks}
                size="sm"
                interactive
              />
            </div>
            <button
              type="button"
              onClick={onToggleInfoDrawer}
              className="w-full text-[11.5px] sm:text-xs text-muted-foreground flex items-center gap-1 truncate mt-0.5 text-left cursor-pointer focus-visible:outline-none"
            >
              {effectiveActivity === 'recording' ? (
                <span className="text-primary font-semibold flex items-center gap-1 truncate h-[18px]">
                  <Mic className="w-3 h-3 animate-pulse shrink-0" />
                  <span className="truncate">recording voice…</span>
                </span>
              ) : effectiveActivity === 'typing' ? (
                <span className="text-primary font-semibold truncate h-[18px] leading-[18px]">typing…</span>
              ) : (
                <VerticalReelTransition
                  items={peerPresenceReelItems}
                  itemHeightPx={18}
                  durationMs={vrtPrefs.durationMs}
                  intervalMs={vrtPrefs.intervalMs}
                  opacityTransition={vrtPrefs.opacityFade}
                  enabled={vrtPrefs.enabled}
                />
              )}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <Button
            size="icon"
            variant="ghost"
            className="h-9 w-9 sm:h-10 sm:w-10 rounded-full shrink-0"
            disabled={!canCallPeer}
            onClick={() => onStartCall('video')}
            title={
              access.canCall
                ? 'Video call'
                : 'Calls unlock after message request acceptance or 2 messages'
            }
            aria-label="Video call"
          >
            <AnimatedVideoCamIcon className="w-5 h-5" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="h-9 w-9 sm:h-10 sm:w-10 rounded-full shrink-0"
            disabled={!canCallPeer}
            onClick={() => onStartCall('audio')}
            title={
              access.canCall
                ? 'Voice call'
                : 'Calls unlock after message request acceptance or 2 messages'
            }
            aria-label="Voice call"
          >
            <AnimatedPhoneRingIcon className="w-5 h-5" />
          </Button>

          <div className="relative">
            <Button
              size="icon"
              variant={showInfoDrawer || menuOpen ? 'secondary' : 'ghost'}
              className="h-9 w-9 sm:h-10 sm:w-10 rounded-full shrink-0"
              onClick={() => setMenuOpen((v) => !v)}
              title="Chat options"
              aria-label="Chat options"
            >
              <MoreVertical className="w-5 h-5" />
            </Button>
          {menuOpen && (
            <div
              onMouseLeave={() => setMenuOpen(false)}
              className="absolute right-0 top-full mt-1.5 w-48 rounded-2xl bg-popover border border-border shadow-xl p-1.5 z-30 sheet-enter"
            >
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onToggleInfoDrawer();
                }}
                className="w-full h-10 px-3 rounded-xl text-left text-xs font-medium hover:bg-secondary flex items-center gap-2.5 cursor-pointer"
              >
                <Info className="w-4 h-4 text-primary" />
                <span>{showInfoDrawer ? 'Hide contact info' : 'Contact info'}</span>
              </button>
              <button
                type="button"
                disabled={!canCallPeer}
                onClick={() => {
                  setMenuOpen(false);
                  onStartCall('audio');
                }}
                className="w-full h-10 px-3 rounded-xl text-left text-xs font-medium hover:bg-secondary flex items-center gap-2.5 cursor-pointer disabled:opacity-50"
              >
                <AnimatedPhoneRingIcon className="w-4 h-4 text-primary" />
                <span>Voice call</span>
              </button>
              <button
                type="button"
                disabled={!canCallPeer}
                onClick={() => {
                  setMenuOpen(false);
                  onStartCall('video');
                }}
                className="w-full h-10 px-3 rounded-xl text-left text-xs font-medium hover:bg-secondary flex items-center gap-2.5 cursor-pointer disabled:opacity-50"
              >
                <AnimatedVideoCamIcon className="w-4 h-4 text-primary" />
                <span>Video call</span>
              </button>
              <div className="my-1 border-t border-border/60" />
              <button
                type="button"
                disabled={deletableMessages.length === 0}
                onClick={() => enterSelectionMode()}
                className="w-full h-10 px-3 rounded-xl text-left text-xs font-medium hover:bg-destructive/10 text-destructive flex items-center gap-2.5 cursor-pointer disabled:opacity-45"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete messages</span>
              </button>
            </div>
          )}
          </div>
        </div>
      </header>

      {selectionMode && (
        <div className="relative z-20 px-3 sm:px-4 py-2 bg-card/95 backdrop-blur-md border-b border-border flex flex-wrap items-center justify-between gap-2 shrink-0 sheet-enter">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-destructive/12 text-destructive px-2.5 py-1 text-xs font-semibold tabular-nums">
              <Trash2 className="w-3.5 h-3.5" />
              {selectedMessages.length} selected
            </span>
            {selectedAttachmentStats.count > 0 && (
              <span className="text-[11px] text-muted-foreground font-mono tabular-nums truncate">
                ({selectedAttachmentStats.count} file{selectedAttachmentStats.count === 1 ? '' : 's'} ·{' '}
                {formatBytes(selectedAttachmentStats.bytes)})
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {deletableFileMessages.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setSelectedIds(deletableFileMessages.map((m) => m.id))}
                className="h-7 rounded-full text-[11px] px-2.5"
              >
                <FileText className="w-3 h-3 mr-1" />
                Files ({deletableFileMessages.length})
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                setSelectedIds(
                  selectedMessages.length === deletableMessages.length
                    ? []
                    : deletableMessages.map((m) => m.id)
                )
              }
              className="h-7 rounded-full text-[11px] px-2.5"
            >
              {selectedMessages.length === deletableMessages.length ? 'Clear all' : 'Select all mine'}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={exitSelectionMode}
              className="h-7 rounded-full text-[11px] px-2.5"
            >
              Cancel
            </Button>
          </div>
        </div>
      )}

      {/* Telegram-style Pinned Message Bar */}
      {conversation?.pinnedMessageId && (
        <div className="relative z-20 px-3 sm:px-4 py-2 bg-card/92 backdrop-blur-md border-b border-border/70 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => scrollToMessage(conversation.pinnedMessageId!)}
            className="min-w-0 flex-1 flex items-center gap-2.5 text-left hover:opacity-85 transition-opacity cursor-pointer"
          >
            <span className="w-7 h-7 rounded-lg bg-primary/15 text-primary grid place-items-center shrink-0">
              <Pin className="w-3.5 h-3.5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-bold text-primary leading-tight">
                Pinned Message
              </div>
              <div className="text-xs text-muted-foreground truncate">
                <RichEmojiText
                  text={conversation.pinnedPreview || 'Encrypted message'}
                  linkify={false}
                />
              </div>
            </div>
          </button>
          <button
            type="button"
            onClick={() =>
              void toggleConversationPin({
                myUid: currentUser.uid,
                peerUid: peer.uid,
                messageId: null,
              }).catch((err) => toast.error(formatAppError(err, 'Unable to unpin message')))
            }
            className="w-7 h-7 rounded-full hover:bg-secondary grid place-items-center text-muted-foreground cursor-pointer shrink-0"
            title="Unpin message"
            aria-label="Unpin message"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {access.isUnverified && (
        <div className="relative z-20 px-3 sm:px-4 py-2.5 bg-amber-500/10 border-b border-amber-500/30 backdrop-blur-md flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-bold text-foreground">
                Unverified Contact · Message Request
              </div>
              <p className="text-[11px] text-muted-foreground truncate">
                {access.isPendingIncoming
                  ? `${peer.displayName} wants to connect with you.`
                  : access.isPendingOutgoing
                  ? `Request sent · Waiting for ${peer.displayName} to accept.`
                  : access.isDeclined
                  ? 'Message request was declined.'
                  : 'Verified automatically after request acceptance or 2 messages.'}
              </p>
            </div>
          </div>
          {access.isPendingIncoming && (
            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                type="button"
                size="sm"
                disabled={respondingRequest}
                onClick={() => void handleRespondRequest('accepted')}
                className="h-8 rounded-full bg-primary text-primary-foreground text-xs px-3.5"
              >
                {respondingRequest ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <>
                    <UserCheck className="w-3.5 h-3.5 mr-1" /> Accept
                  </>
                )}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={respondingRequest}
                onClick={() => void handleRespondRequest('declined')}
                className="h-8 rounded-full text-xs px-3"
              >
                Decline
              </Button>
            </div>
          )}
        </div>
      )}

      {noKey && (
        <div className="relative z-10 m-3 p-3 rounded-2xl bg-card/95 border border-border text-muted-foreground text-xs flex items-start gap-2 shadow-sm">
          <ShieldAlert className="w-4 h-4 mt-0.5 text-primary shrink-0" />
          <span>
            {!myPrivateKey
              ? 'Syncing your encryption key…'
              : "This contact hasn't published an encryption key yet."}
          </span>
        </div>
      )}

      {dragActive && (
        <div className="pointer-events-none absolute inset-4 z-30 flex flex-col items-center justify-center rounded-3xl border-2 border-dashed border-primary bg-background/90 text-foreground backdrop-blur">
          <FileUp className="w-8 h-8 mb-2 text-primary" />
          <p className="font-semibold text-sm">Drop files to send encrypted</p>
        </div>
      )}

      {/* Timeline */}
      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
          setShowScrollBottom(distFromBottom > 180);
        }}
        className="relative z-10 flex-1 overflow-y-auto scrollbar-thin px-3 sm:px-5 py-4 space-y-1"
      >
        {messages.length === 0 && (
          <div className="mx-auto my-6 max-w-sm rounded-2xl bg-card/90 backdrop-blur-md border border-border/70 px-4 py-3 text-center text-xs text-muted-foreground shadow-sm">
            <AnimatedShieldLockIcon className="w-3.5 h-3.5 text-primary inline mr-1 -mt-0.5" active />
            Messages and calls are end-to-end encrypted. No one outside of this chat can read or listen to them.
          </div>
        )}

        {groupedDates.map(({ m, showDate, isContinuation }) => {
          const mine = m.senderId === currentUser.uid;
          const gifPayload = !m.decryptionError ? parseGifMessage(m.text) : null;
          const reactionEntries = Object.entries(m.reactions || {});
          const reactionCounts = reactionEntries.reduce<Record<string, { count: number; mine: boolean }>>(
            (acc, [uid, emoji]) => {
              if (!acc[emoji]) acc[emoji] = { count: 0, mine: false };
              acc[emoji].count += 1;
              if (uid === currentUser.uid) acc[emoji].mine = true;
              return acc;
            },
            {}
          );
          const actionOpen = !selectionMode && actionMessageId === m.id;
          const canSelectThis = mine && !m.id.startsWith('pending_');
          const isSelected = selectedSet.has(m.id);
          return (
            <React.Fragment key={m.id}>
              {showDate && (
                <div className="flex justify-center py-2">
                  <span className="rounded-lg bg-card/90 border border-border/60 px-3 py-1 text-[11px] font-medium text-muted-foreground shadow-xs">
                    {formatDateBadge(m.createdAtMs)}
                  </span>
                </div>
              )}

              <SwipeableMessageRow
                messageId={m.id}
                mine={mine}
                disabled={selectionMode || m.id.startsWith('pending_')}
                highlighted={highlightedId === m.id}
                onReply={() => handleStartReply(m)}
                className={`group/msg msg-enter relative flex flex-col ${
                  mine ? 'items-end' : 'items-start'
                } ${isContinuation ? 'mt-0.5' : 'mt-2'} ${
                  selectionMode
                    ? canSelectThis
                      ? 'cursor-pointer'
                      : 'opacity-55'
                    : ''
                }`}
              >
                <div
                  onClick={
                    selectionMode
                      ? () => {
                          if (canSelectThis) {
                            toggleSelectMessage(m.id);
                          } else {
                            toast.info('You can only delete messages you sent');
                          }
                        }
                      : undefined
                  }
                  className={`flex items-end gap-1.5 max-w-[90%] sm:max-w-[74%] ${
                    mine ? 'ml-auto flex-row-reverse' : 'mr-auto flex-row'
                  }`}
                >
                  {selectionMode && canSelectThis && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelectMessage(m.id);
                      }}
                      aria-label={isSelected ? 'Deselect message' : 'Select message'}
                      className={`w-5 h-5 mb-1 rounded-full border-2 grid place-items-center shrink-0 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-destructive border-destructive text-white'
                          : 'border-muted-foreground/50 bg-card/80 hover:border-destructive'
                      }`}
                    >
                      {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                    </button>
                  )}
                  <div
                    style={{
                      background: mine ? 'var(--bubble-out)' : 'var(--bubble-in)',
                      color: mine ? 'var(--bubble-out-foreground)' : 'var(--bubble-in-foreground)',
                    }}
                    className={`min-w-0 ${
                      gifPayload ? 'p-1.5' : 'px-3 py-2'
                    } rounded-2xl text-[14.5px] leading-snug shadow-xs transition-all ${
                      mine
                        ? isContinuation
                          ? ''
                          : 'rounded-tr-sm'
                        : isContinuation
                        ? 'border border-border/40'
                        : 'rounded-tl-sm border border-border/40'
                    } ${isSelected ? 'ring-2 ring-destructive ring-offset-1 ring-offset-background' : ''} ${
                      m.decryptionError ? 'italic opacity-75' : ''
                    } ${selectionMode ? 'pointer-events-none' : ''}`}
                  >
                    {m.forwardedFrom && (
                      <div className="mb-1 flex items-center gap-1 text-[11px] font-medium text-primary/90">
                        <Forward className="w-3 h-3 shrink-0" />
                        <span className="truncate">Forwarded from {m.forwardedFrom}</span>
                      </div>
                    )}

                    {m.replyTo && (
                      <button
                        type="button"
                        onClick={() => scrollToMessage(m.replyTo!.id)}
                        className="w-full text-left mb-1.5 rounded-xl bg-black/8 dark:bg-white/10 border-l-[3px] border-primary px-2.5 py-1.5 text-xs hover:opacity-85 transition-opacity cursor-pointer"
                      >
                        <div className="font-semibold text-primary truncate text-[11px]">
                          {m.replyTo.senderName}
                        </div>
                        <div className="truncate opacity-80">
                          <RichEmojiText text={m.replyTo.snippet} linkify={false} />
                        </div>
                      </button>
                    )}

                    {gifPayload ? (
                      <GifMessageBubble
                        gif={gifPayload}
                        onPreview={(url, title) => setLightbox({ url, fileName: title })}
                      />
                    ) : (
                      m.text && (
                        <div
                          className={`whitespace-pre-wrap break-words ${
                            isJumboEmojiOnly(m.text) ? 'py-0.5' : ''
                          }`}
                        >
                          <RichEmojiText text={m.text} allowJumbo />
                        </div>
                      )
                    )}

                    {m.attachment && (
                      <div className={m.text ? 'mt-2' : ''}>
                        <AttachmentCard
                          attachment={m.attachment}
                          conversationId={m.conversationId}
                          messageId={m.id}
                          isOwnMessage={mine}
                          senderName={mine ? currentUser.displayName : peer.displayName}
                          aesKey={m.decryptionAesKey || conversationAesKey}
                          keyTag={
                            m.decryptionKeyTag ||
                            `${currentUser.publicKeyJwk?.x || 'me'}:${peer.publicKeyJwk?.x || 'peer'}`
                          }
                          onCancelUpload={(attachmentId) => void handleCancelUpload(attachmentId, m)}
                          onPreviewImage={(url, fileName) => setLightbox({ url, fileName })}
                        />
                      </div>
                    )}

                    <div
                      className={`text-[10.5px] ${
                        gifPayload ? 'px-1.5 pt-1 pb-0.5' : 'mt-1'
                      } opacity-75 flex items-center gap-1 tabular-nums ${
                        mine ? 'justify-end' : ''
                      }`}
                    >
                      {m.editedAtMs && <span className="italic">edited</span>}
                      <span>
                        {new Date(m.createdAtMs).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      {mine && <CheckCheck className="w-3.5 h-3.5 read-tick" />}
                    </div>
                  </div>

                  {!selectionMode && !m.id.startsWith('pending_') && (
                    <button
                      type="button"
                      onClick={() => setActionMessageId(actionOpen ? null : m.id)}
                      className={`w-7 h-7 rounded-full bg-card/90 border border-border/70 shadow-xs grid place-items-center text-muted-foreground hover:text-foreground shrink-0 cursor-pointer transition-opacity ${
                        actionOpen ? 'opacity-100' : 'opacity-65 md:opacity-0 md:group-hover/msg:opacity-100 focus:opacity-100'
                      }`}
                      title="React, reply, edit, forward, or pin"
                      aria-label="Message actions"
                    >
                      <SmilePlus className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {actionOpen && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.94, y: 6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 28 }}
                    className="mt-1 z-20 flex flex-wrap items-center gap-1 rounded-2xl bg-popover/95 backdrop-blur-xl border border-border px-2 py-1.5 shadow-xl"
                  >
                    {QUICK_REACTIONS.map((em) => (
                      <motion.button
                        key={em}
                        type="button"
                        whileHover={{ scale: 1.24, y: -2 }}
                        whileTap={{ scale: 0.84 }}
                        onClick={() => void handleToggleReaction(m, em)}
                        className="w-7 h-7 rounded-full hover:bg-secondary grid place-items-center cursor-pointer"
                      >
                        <IosEmojiImg emoji={em} className="w-4 h-4" />
                      </motion.button>
                    ))}
                    <span className="h-4 w-px bg-border mx-0.5" />
                    <button
                      type="button"
                      onClick={() => handleStartReply(m)}
                      className="h-7 px-2 rounded-lg hover:bg-secondary text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                    >
                      <Reply className="w-3.5 h-3.5 text-primary" />
                      <span>Reply</span>
                    </button>
                    {mine && m.text && !gifPayload && !m.decryptionError && !m.attachment && (
                      <button
                        type="button"
                        onClick={() => handleStartEdit(m)}
                        className="h-7 px-2 rounded-lg hover:bg-secondary text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5 text-primary" />
                        <span>Edit</span>
                      </button>
                    )}
                    {m.text && !m.decryptionError && (
                      <button
                        type="button"
                        onClick={() => {
                          setActionMessageId(null);
                          setForwardMsg(m);
                        }}
                        className="h-7 px-2 rounded-lg hover:bg-secondary text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                      >
                        <Forward className="w-3.5 h-3.5 text-primary" />
                        <span>Forward</span>
                      </button>
                    )}
                    {!m.decryptionError && (
                      <button
                        type="button"
                        onClick={() => void handleTogglePin(m)}
                        className="h-7 px-2 rounded-lg hover:bg-secondary text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                      >
                        {conversation?.pinnedMessageId === m.id ? (
                          <>
                            <PinOff className="w-3.5 h-3.5 text-primary" />
                            <span>Unpin</span>
                          </>
                        ) : (
                          <>
                            <Pin className="w-3.5 h-3.5 text-primary" />
                            <span>Pin</span>
                          </>
                        )}
                      </button>
                    )}
                    {m.text && !gifPayload && (
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(m.text);
                          setActionMessageId(null);
                          toast.success('Copied message');
                        }}
                        className="h-7 px-2 rounded-lg hover:bg-secondary text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </button>
                    )}
                    {mine && (
                      <>
                        <button
                          type="button"
                          onClick={() => enterSelectionMode(m.id)}
                          className="h-7 px-2 rounded-lg hover:bg-secondary text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                        >
                          <CheckSquare className="w-3.5 h-3.5 text-primary" />
                          <span>Select</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteMessage(m)}
                          className="h-7 px-2 rounded-lg hover:bg-destructive/10 text-destructive text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete</span>
                        </button>
                      </>
                    )}
                  </motion.div>
                )}

                {Object.keys(reactionCounts).length > 0 && (
                  <div className={`flex flex-wrap gap-1 mt-1 ${mine ? 'justify-end' : 'justify-start'}`}>
                    {Object.entries(reactionCounts).map(([emoji, info]) => (
                      <motion.button
                        key={emoji}
                        type="button"
                        layout
                        initial={{ scale: 0.7, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        whileHover={{ scale: 1.12, y: -1 }}
                        whileTap={{ scale: 0.86 }}
                        onClick={() => void handleToggleReaction(m, emoji)}
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] border shadow-xs cursor-pointer ${
                          info.mine
                            ? 'bg-primary/15 border-primary/40 text-foreground font-semibold'
                            : 'bg-card border-border text-muted-foreground'
                        }`}
                      >
                        <IosEmojiImg emoji={emoji} className="w-3.5 h-3.5" />
                        {info.count > 1 && <span className="tabular-nums">{info.count}</span>}
                      </motion.button>
                    ))}
                  </div>
                )}
              </SwipeableMessageRow>
            </React.Fragment>
          );
        })}

        {effectiveActivity === 'recording' ? (
          <div
            className="msg-enter flex items-center gap-2.5 px-3.5 py-2.5 w-fit rounded-2xl rounded-tl-sm border border-primary/30 shadow-xs mt-2"
            style={{ background: 'var(--bubble-in)' }}
          >
            <span className="w-6 h-6 rounded-full bg-destructive/15 text-destructive grid place-items-center shrink-0">
              <Mic className="w-3.5 h-3.5 animate-pulse" />
            </span>
            <div className="flex items-center gap-[2.5px] h-4" aria-hidden="true">
              {[45, 85, 60, 100, 70, 90, 50, 75].map((h, i) => (
                <span
                  key={i}
                  className="w-[3px] rounded-full bg-primary voice-wave-bar"
                  style={{ height: `${h}%`, animationDelay: `${i * 75}ms` }}
                />
              ))}
            </div>
            <span className="text-xs font-medium text-primary">Recording voice note…</span>
          </div>
        ) : effectiveActivity === 'typing' ? (
          <div
            className="flex items-center gap-1.5 px-3.5 py-2.5 w-fit rounded-2xl rounded-tl-sm border border-border/40 shadow-xs mt-2"
            style={{ background: 'var(--bubble-in)' }}
          >
            <span className="typing-dot" />
            <span className="typing-dot" />
            <span className="typing-dot" />
          </div>
        ) : null}
      </div>

      {/* Scroll to Bottom Button */}
      {showScrollBottom && (
        <button
          type="button"
          onClick={() => scrollToBottom(true)}
          className="absolute right-4 bottom-20 z-20 w-10 h-10 rounded-full bg-card border border-border shadow-md grid place-items-center text-muted-foreground hover:text-foreground cursor-pointer"
          aria-label="Scroll to latest messages"
        >
          <ChevronDown className="w-5 h-5" />
        </button>
      )}

      {/* Unified iOS Emoji & Thousands-of-GIFs Expression Tray */}
      <AnimatePresence>
        {emojiOpen && (
          <ExpressionTray
            onSelectEmoji={(em) => composerRef.current?.insertEmoji(em)}
            onSelectGif={(gif: GifItem) => {
              setEmojiOpen(false);
              void sendDirectText(encodeGifMessage(gif));
            }}
            onClose={() => setEmojiOpen(false)}
          />
        )}
      </AnimatePresence>

      {/* WhatsApp-Style 2x4 Attachment Sheet */}
      <AnimatePresence>
        {attachSheetOpen && (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.985 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-20 mx-2 sm:mx-3 mb-1.5 rounded-3xl bg-card border border-border p-4 shadow-xl"
          >
            <div className="grid grid-cols-4 gap-3">
              {[
                {
                  label: 'Gallery',
                  icon: ImageIcon,
                  tone: 'bg-sky-500 text-white',
                  onClick: () => imageInputRef.current?.click(),
                },
                {
                  label: 'Camera',
                  icon: Camera,
                  tone: 'bg-rose-500 text-white',
                  onClick: () => cameraInputRef.current?.click(),
                },
                {
                  label: 'Location',
                  icon: MapPin,
                  tone: 'bg-emerald-600 text-white',
                  onClick: handleShareLocation,
                },
                {
                  label: 'Contact',
                  icon: UserSquare2,
                  tone: 'bg-blue-600 text-white',
                  onClick: () => {
                    setAttachSheetOpen(false);
                    setContactShareOpen(true);
                  },
                },
                {
                  label: 'Document',
                  icon: FileText,
                  tone: 'bg-indigo-600 text-white',
                  onClick: () => fileInputRef.current?.click(),
                },
                {
                  label: 'Audio',
                  icon: Headphones,
                  tone: 'bg-orange-500 text-white',
                  onClick: () => audioInputRef.current?.click(),
                },
                {
                  label: 'Poll',
                  icon: BarChart3,
                  tone: 'bg-amber-500 text-white',
                  onClick: () => {
                    setAttachSheetOpen(false);
                    setPollOpen(true);
                  },
                },
                {
                  label: 'Voice',
                  icon: Mic,
                  tone: 'bg-teal-600 text-white',
                  onClick: () => void startRecording(),
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    disabled={noKey}
                    onClick={item.onClick}
                    className="flex flex-col items-center gap-1.5 cursor-pointer group active:scale-90 transition-transform disabled:opacity-50"
                  >
                    <span
                      className={`w-12 h-12 rounded-2xl ${item.tone} grid place-items-center shadow-sm group-hover:scale-105 transition-transform`}
                    >
                      <Icon className="w-5 h-5" />
                    </span>
                    <span className="text-[11px] font-medium text-muted-foreground">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Reply / Edit Banner stacked cleanly above composer pill */}
      {editingMsg ? (
        <div className="relative z-20 mx-2 sm:mx-3 mb-1 rounded-2xl bg-card border border-primary/40 px-3 py-2 flex items-center justify-between gap-2 shadow-sm sheet-enter shrink-0">
          <div className="min-w-0 flex-1 border-l-[3px] border-primary pl-2.5">
            <div className="text-[11px] font-semibold text-primary flex items-center gap-1">
              <Pencil className="w-3 h-3" />
              <span>Editing message</span>
            </div>
            <div className="text-xs text-muted-foreground truncate">
              <RichEmojiText text={editingMsg.text} linkify={false} />
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingMsg(null);
              setText('');
            }}
            className="w-7 h-7 rounded-full hover:bg-secondary grid place-items-center text-muted-foreground cursor-pointer shrink-0"
            aria-label="Cancel edit"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : replyingTo ? (
        <div className="relative z-20 mx-2 sm:mx-3 mb-1 rounded-2xl bg-card border border-border px-3 py-2 flex items-center justify-between gap-2 shadow-sm sheet-enter shrink-0">
          <div className="min-w-0 flex-1 border-l-[3px] border-primary pl-2.5">
            <div className="text-[11px] font-semibold text-primary truncate">
              Replying to {replyingTo.senderName}
            </div>
            <div className="text-xs text-muted-foreground truncate">
              <RichEmojiText text={replyingTo.snippet} linkify={false} />
            </div>
          </div>
          <button
            type="button"
            onClick={() => setReplyingTo(null)}
            className="w-7 h-7 rounded-full hover:bg-secondary grid place-items-center text-muted-foreground cursor-pointer shrink-0"
            aria-label="Cancel reply"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : null}

      {/* Pill Composer Bar or Message Request Gate */}
      {selectionMode ? (
        <div className="relative z-20 mx-2 sm:mx-3 mb-2 rounded-2xl bg-card/95 backdrop-blur-xl border border-border px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2.5 shadow-lg shrink-0 pb-safe sheet-enter">
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-semibold text-foreground truncate">
              {selectedMessages.length === 0
                ? 'Tap messages to select'
                : `${selectedMessages.length} message${selectedMessages.length === 1 ? '' : 's'} selected`}
            </div>
            <div className="text-[11px] text-muted-foreground truncate">
              {selectedAttachmentStats.count > 0
                ? `${selectedAttachmentStats.count} attached file${selectedAttachmentStats.count === 1 ? '' : 's'} (${formatBytes(selectedAttachmentStats.bytes)}) will also be removed`
                : 'You can delete any messages you sent'}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={exitSelectionMode}
              className="h-9 rounded-full px-3 text-xs"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={selectedMessages.length === 0}
              onClick={() => setConfirmDeleteOpen(true)}
              className="h-9 rounded-full px-4 text-xs font-semibold"
            >
              <Trash2 className="w-3.5 h-3.5 mr-1.5" />
              Delete ({selectedMessages.length})
            </Button>
          </div>
        </div>
      ) : !access.canSendMessages ? (
        <div className="relative z-20 w-full max-w-full min-w-0 px-3 py-3 border-t border-border/70 bg-card/95 backdrop-blur-md shrink-0 pb-safe">
          <div className="max-w-xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2.5 rounded-2xl bg-secondary/70 border border-border px-4 py-3">
            <div className="text-center sm:text-left min-w-0">
              <p className="text-xs font-semibold text-foreground">
                {access.isPendingOutgoing && !access.isDeclined
                  ? `Request sent to ${peer.displayName}`
                  : currentUser.isGuest
                  ? 'Guest accounts require message request acceptance'
                  : access.peerHasBadge
                  ? `${peer.displayName} has a verified badge`
                  : 'Message request required'}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {access.isPendingOutgoing && !access.isDeclined
                  ? 'Messages and calls unlock once they accept your request.'
                  : access.isDeclined
                  ? 'Your previous request was declined. You can send a new request.'
                  : 'Send a message request to start chatting or calling once accepted.'}
              </p>
            </div>
            {(!access.isPendingOutgoing || access.isDeclined) && (
              <Button
                type="button"
                size="sm"
                disabled={sendingRequest || noKey}
                onClick={() => void handleSendRequest()}
                className="h-9 rounded-full bg-primary hover:bg-primary/90 text-primary-foreground shrink-0 px-4"
              >
                {sendingRequest ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                ) : (
                  <Send className="w-3.5 h-3.5 mr-1.5" />
                )}
                Send Message Request
              </Button>
            )}
          </div>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
          className="relative z-20 w-full max-w-full min-w-0 px-2 sm:px-3 py-2 flex items-center gap-1.5 sm:gap-2 text-foreground shrink-0 pb-safe"
        >
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*,video/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void sendFile(f);
              e.target.value = '';
            }}
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void sendFile(f);
              e.target.value = '';
            }}
          />
          <input
            ref={audioInputRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void sendFile(f);
              e.target.value = '';
            }}
          />
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files || []);
              for (const f of files) void sendFile(f);
              e.target.value = '';
            }}
          />

          {recording ? (
            <div className="flex-1 min-w-0 flex items-center gap-2 sm:gap-3 px-3 sm:px-4 h-11 sm:h-12 rounded-full bg-card border border-destructive/40 shadow-sm">
              <span className="recording-dot shrink-0" />
              <div className="flex items-center gap-[2.5px] h-4 shrink-0" aria-hidden="true">
                {[45, 90, 60, 100, 75, 50].map((h, i) => (
                  <span
                    key={i}
                    className="w-[3px] rounded-full bg-destructive voice-wave-bar"
                    style={{ height: `${h}%`, animationDelay: `${i * 75}ms` }}
                  />
                ))}
              </div>
              <span className="text-xs sm:text-sm font-medium flex-1 truncate">
                Recording voice note…
              </span>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                onClick={cancelRecording}
                className="h-8 w-8 sm:h-9 sm:w-9 rounded-full hover:bg-secondary text-muted-foreground shrink-0 active:scale-90 transition-transform"
                title="Discard voice note"
                aria-label="Discard voice note"
              >
                <Trash2 className="w-4 h-4" />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                onClick={stopRecording}
                className="h-8 w-8 sm:h-9 sm:w-9 rounded-full bg-destructive/15 text-destructive shrink-0 active:scale-90 transition-transform"
                title="Stop & send voice note"
                aria-label="Stop & send voice note"
              >
                <Square className="w-4 h-4 fill-current" />
              </Button>
            </div>
          ) : (
            <div className="flex-1 min-w-0 flex items-center gap-0.5 sm:gap-1 rounded-full airhub-composer-pill px-1.5 sm:px-2 min-h-[44px] sm:min-h-[48px]">
              <button
                type="button"
                disabled={noKey}
                onClick={() => {
                  setAttachSheetOpen(false);
                  setEmojiOpen((v) => !v);
                }}
                className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full hover:bg-secondary grid place-items-center cursor-pointer shrink-0 active:scale-90 transition-all ${
                  emojiOpen ? 'text-primary bg-secondary' : 'text-muted-foreground'
                }`}
                title="Emoji & GIFs"
              >
                <AnimatedSmileSparkIcon className="w-5 h-5" active={emojiOpen} />
              </button>

              <RichEmojiComposer
                ref={composerRef}
                value={text}
                onChange={handleType}
                onSubmit={() => void send()}
                onPasteFile={(file) => void sendFile(file)}
                onPasteGifUrl={(gif) => void sendDirectText(encodeGifMessage(gif))}
                placeholder={noKey ? 'Syncing encryption key…' : 'Message'}
                disabled={noKey}
              />

              <button
                type="button"
                disabled={noKey}
                onClick={() => {
                  setEmojiOpen(false);
                  setAttachSheetOpen((v) => !v);
                }}
                className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full hover:bg-secondary grid place-items-center cursor-pointer shrink-0 active:scale-90 transition-all ${
                  attachSheetOpen ? 'text-primary bg-secondary' : 'text-muted-foreground'
                }`}
                title="Attachments"
              >
                <AnimatedPaperclipIcon className="w-5 h-5" />
              </button>

              {!text.trim() && (
                <button
                  type="button"
                  disabled={noKey}
                  onClick={() => cameraInputRef.current?.click()}
                  className="w-8 h-8 sm:w-9 sm:h-9 rounded-full hover:bg-secondary grid place-items-center text-muted-foreground cursor-pointer shrink-0 active:scale-90 transition-all"
                  title="Camera"
                >
                  <Camera className="w-5 h-5" />
                </button>
              )}
            </div>
          )}

          {text.trim() ? (
            <Button
              type="submit"
              size="icon"
              className="h-11 w-11 sm:h-12 sm:w-12 rounded-full bg-primary text-primary-foreground hover:bg-primary/90 active:scale-90 transition-transform shadow-md shadow-primary/25 shrink-0"
              disabled={noKey || sending}
              aria-label={editingMsg ? 'Save edited message' : 'Send message'}
            >
              {editingMsg ? <Check className="w-4 h-4" /> : <AnimatedSendPlaneIcon className="w-4 h-4" />}
            </Button>
          ) : !recording ? (
            <Button
              type="button"
              size="icon"
              disabled={noKey}
              onClick={() => void startRecording()}
              title="Record voice note"
              aria-label="Record voice note"
              className="h-11 w-11 sm:h-12 sm:w-12 rounded-full bg-primary text-primary-foreground hover:bg-primary/90 active:scale-90 transition-transform shadow-md shadow-primary/25 shrink-0"
            >
              <AnimatedMicWaveIcon className="w-5 h-5" recording={recording} />
            </Button>
          ) : null}
        </form>
      )}

      {/* Poll Dialog */}
      <Dialog open={pollOpen} onOpenChange={setPollOpen}>
        <DialogContent className="max-w-sm rounded-3xl bg-card border-border">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <BarChart3 className="w-5 h-5 text-primary" />
              <span>Create Quick Poll</span>
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => void handleSendPoll(e)} className="space-y-3">
            <Input
              value={pollQuestion}
              onChange={(e) => setPollQuestion(e.target.value)}
              placeholder="Ask a question…"
              className="h-11 rounded-xl"
              required
            />
            <Input
              value={pollOptA}
              onChange={(e) => setPollOptA(e.target.value)}
              placeholder="Option 1 (e.g. Yes)"
              className="h-10 rounded-xl"
            />
            <Input
              value={pollOptB}
              onChange={(e) => setPollOptB(e.target.value)}
              placeholder="Option 2 (e.g. No)"
              className="h-10 rounded-xl"
            />
            <Button
              type="submit"
              className="w-full h-11 rounded-full bg-primary text-primary-foreground font-semibold"
            >
              Send Encrypted Poll
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Share Contact Dialog */}
      <Dialog open={contactShareOpen} onOpenChange={setContactShareOpen}>
        <DialogContent className="max-w-sm rounded-3xl bg-card border-border">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <UserSquare2 className="w-5 h-5 text-primary" />
              <span>Share Contact Card</span>
            </DialogTitle>
          </DialogHeader>
          <div className="max-h-72 overflow-y-auto scrollbar-thin space-y-1">
            {contacts.filter((c) => c.uid !== currentUser.uid).length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-6">
                No directory contacts available to share.
              </p>
            ) : (
              contacts
                .filter((c) => c.uid !== currentUser.uid)
                .map((c) => (
                  <button
                    key={c.uid}
                    type="button"
                    onClick={() => {
                      setContactShareOpen(false);
                      void sendDirectText(
                        `👤 Contact Card: ${c.displayName} (${c.handle})${
                          c.role ? ` — ${c.role}` : ''
                        }`
                      );
                    }}
                    className="w-full min-h-[52px] rounded-2xl px-2.5 py-2 hover:bg-secondary flex items-center gap-3 text-left cursor-pointer"
                  >
                    <Avatar className="w-9 h-9 shrink-0">
                      {c.avatarUrl && <AvatarImage src={c.avatarUrl} alt={c.displayName} />}
                      <AvatarFallback
                        className="text-white text-xs font-semibold"
                        style={{ backgroundColor: c.accentColor }}
                      >
                        {c.displayName.charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold truncate">{c.displayName}</p>
                      <p className="text-xs text-muted-foreground truncate">{c.handle}</p>
                    </div>
                  </button>
                ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Lightbox */}
      {lightbox && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6"
          onClick={() => setLightbox(null)}
        >
          <div
            className="relative max-h-[90vh] max-w-4xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightbox(null)}
              className="absolute -top-10 right-0 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 cursor-pointer"
              aria-label="Close image preview"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={lightbox.url}
              alt={lightbox.fileName}
              referrerPolicy="no-referrer"
              className="max-h-[82vh] rounded-lg object-contain"
            />
            <p className="mt-2 text-center text-xs text-white/80">{lightbox.fileName}</p>
          </div>
        </div>
      )}
      <ForwardMessageModal
        open={Boolean(forwardMsg)}
        onOpenChange={(open) => {
          if (!open) setForwardMsg(null);
        }}
        sender={currentUser}
        myPrivateKey={myPrivateKey}
        contacts={contacts}
        groups={groups}
        messageText={forwardMsg?.text || ''}
        forwardedFrom={
          forwardMsg?.senderId === currentUser.uid
            ? currentUser.displayName
            : peer.displayName
        }
      />
      <DeleteMessagesConfirmDialog
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        selectedCount={selectedMessages.length}
        attachmentCount={selectedAttachmentStats.count}
        attachmentTotalBytes={selectedAttachmentStats.bytes}
        deleting={batchDeleting}
        deletedSoFar={batchDeletedCount}
        onConfirm={() => void handleBatchDeleteConfirm()}
      />
    </div>
  );
};

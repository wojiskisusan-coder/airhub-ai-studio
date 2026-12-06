import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Camera,
  CheckCheck,
  ChevronDown,
  FileText,
  FileUp,
  Headphones,
  Image as ImageIcon,
  Info,
  Lock,
  MapPin,
  Mic,
  MoreVertical,
  Paperclip,
  Phone,
  Send,
  ShieldAlert,
  Smile,
  Square,
  UserSquare2,
  Video,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import { DecryptedMessage, UserPublicProfile } from '../types/chat';
import { AirHubThemeId } from '../lib/chatThemes';
import { formatAppError } from '../lib/firebase';
import { encodeGifMessage, GifItem, parseGifMessage } from '../lib/gifLibrary';
import {
  realtimeClient,
  sendEncryptedAttachmentWithProgress,
  sendEncryptedTextMessage,
  sendTypingStateFirestore,
} from '../lib/realtimeClient';
import { AttachmentCard } from './AttachmentCard';
import { ExpressionTray } from './ExpressionTray';
import { GifMessageBubble } from './GifMessageBubble';
import { VerifiedBadge } from './VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';

interface ChatViewProps {
  currentUser: UserPublicProfile;
  peer: UserPublicProfile;
  messages: DecryptedMessage[];
  myPrivateKey: CryptoKey | null;
  conversationAesKey: CryptoKey | null;
  chatTheme: AirHubThemeId;
  isPeerOnline: boolean;
  isPeerTyping: boolean;
  showInfoDrawer: boolean;
  contacts?: UserPublicProfile[];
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

export const ChatView: React.FC<ChatViewProps> = ({
  currentUser,
  peer,
  messages,
  myPrivateKey,
  conversationAesKey,
  chatTheme,
  isPeerOnline,
  isPeerTyping,
  showInfoDrawer,
  contacts = [],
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

  const [pollOpen, setPollOpen] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptA, setPollOptA] = useState('');
  const [pollOptB, setPollOptB] = useState('');

  const [contactShareOpen, setContactShareOpen] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const typingStopTimerRef = useRef<number | null>(null);
  const lastTypingEmitRef = useRef<number>(0);
  const lastFirestoreTypingAtRef = useRef<number>(0);

  const scrollToBottom = (smooth = true) => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto',
    });
  };

  useEffect(() => {
    scrollToBottom(true);
  }, [messages.length, peer.uid, isPeerTyping]);

  useEffect(() => {
    return () => {
      if (typingStopTimerRef.current) {
        window.clearTimeout(typingStopTimerRef.current);
      }
      realtimeClient.send('typing:state', { targetId: null, peerId: peer.uid });
      if (lastFirestoreTypingAtRef.current > 0) {
        lastFirestoreTypingAtRef.current = 0;
        void sendTypingStateFirestore(currentUser.uid, peer.uid, false);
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

  const sendDirectText = async (body: string) => {
    const t = body.trim();
    if (!t || sending || !myPrivateKey) return false;
    setSending(true);
    try {
      await sendEncryptedTextMessage({
        myUid: currentUser.uid,
        myPublicKeyX: currentUser.publicKeyJwk?.x,
        peer,
        myPrivateKey,
        text: t,
      });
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
    const ok = await sendDirectText(t);
    if (!ok) setText(t);
  };

  const sendFile = async (file: File) => {
    if (!myPrivateKey) {
      toast.error('Local encryption key is unavailable.');
      return;
    }
    setAttachSheetOpen(false);
    const caption = text.trim();
    if (caption) setText('');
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
    } catch (err) {
      toast.error(formatAppError(err, 'Upload failed'));
    } finally {
      if (activeAttachmentId) {
        abortControllersRef.current.delete(activeAttachmentId);
      }
    }
  };

  const handleCancelUpload = (attachmentId: string) => {
    const controller = abortControllersRef.current.get(attachmentId);
    if (controller) {
      controller.abort();
      abortControllersRef.current.delete(attachmentId);
    }
  };

  const startRecording = async () => {
    setAttachSheetOpen(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      recordedChunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) recordedChunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordedChunksRef.current, {
          type: rec.mimeType || 'audio/webm',
        });
        const file = new File([blob], `voice-${Date.now()}.webm`, {
          type: blob.type || 'audio/webm',
        });
        await sendFile(file);
      };
      rec.start();
      recorderRef.current = rec;
      setRecording(true);
    } catch {
      toast.error('Microphone unavailable');
    }
  };

  const stopRecording = () => {
    recorderRef.current?.stop();
    setRecording(false);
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
        setDragActive(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragActive(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        const files = Array.from(e.dataTransfer.files || []);
        for (const f of files) void sendFile(f);
      }}
    >
      {/* Subtle WhatsApp Doodle Wallpaper Overlay */}
      <div className="chat-doodle-bg" />

      {/* Top WhatsApp Bar */}
      <header className="relative z-20 px-2 sm:px-4 py-2.5 border-b border-border/80 bg-card/95 backdrop-blur-md flex items-center gap-2 text-foreground shrink-0 pt-safe">
        <Button
          size="icon"
          variant="ghost"
          className="md:hidden h-10 w-10 rounded-full shrink-0"
          onClick={onBack}
          aria-label="Back to chats"
        >
          <ArrowLeft className="w-5 h-5" />
        </Button>

        <button
          type="button"
          onClick={onToggleInfoDrawer}
          className="flex items-center gap-2.5 flex-1 min-w-0 text-left rounded-xl py-0.5 pr-2 hover:bg-secondary/50 transition-colors cursor-pointer"
        >
          <Avatar className="w-10 h-10 shrink-0">
            {peer.avatarUrl && <AvatarImage src={peer.avatarUrl} alt={peer.displayName} />}
            <AvatarFallback
              className="text-white font-semibold"
              style={{ backgroundColor: peer.accentColor }}
            >
              {peer.displayName.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>

          <div className="min-w-0 flex-1">
            <div className="font-semibold text-[15px] truncate flex items-center gap-1.5">
              <span className="truncate">{peer.displayName}</span>
              <VerifiedBadge
                tier={peer.verifiedBadge}
                perks={peer.badgePerks}
                size="sm"
                interactive
              />
            </div>
            <div className="text-xs text-muted-foreground flex items-center gap-1 truncate">
              {isPeerTyping ? (
                <span className="text-primary font-semibold">typing…</span>
              ) : (
                <>
                  <span>{isPeerOnline ? 'online' : 'last seen recently'}</span>
                  <span>·</span>
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>encrypted</span>
                </>
              )}
            </div>
          </div>
        </button>

        <Button
          size="icon"
          variant="ghost"
          className="h-10 w-10 rounded-full shrink-0"
          disabled={noKey}
          onClick={() => onStartCall('video')}
          title="Video call"
        >
          <Video className="w-5 h-5" />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          className="h-10 w-10 rounded-full shrink-0"
          disabled={noKey}
          onClick={() => onStartCall('audio')}
          title="Voice call"
        >
          <Phone className="w-5 h-5" />
        </Button>

        <div className="relative">
          <Button
            size="icon"
            variant={showInfoDrawer || menuOpen ? 'secondary' : 'ghost'}
            className="h-10 w-10 rounded-full shrink-0"
            onClick={() => setMenuOpen((v) => !v)}
            title="Chat options"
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
                disabled={noKey}
                onClick={() => {
                  setMenuOpen(false);
                  onStartCall('audio');
                }}
                className="w-full h-10 px-3 rounded-xl text-left text-xs font-medium hover:bg-secondary flex items-center gap-2.5 cursor-pointer disabled:opacity-50"
              >
                <Phone className="w-4 h-4 text-primary" />
                <span>Voice call</span>
              </button>
              <button
                type="button"
                disabled={noKey}
                onClick={() => {
                  setMenuOpen(false);
                  onStartCall('video');
                }}
                className="w-full h-10 px-3 rounded-xl text-left text-xs font-medium hover:bg-secondary flex items-center gap-2.5 cursor-pointer disabled:opacity-50"
              >
                <Video className="w-4 h-4 text-primary" />
                <span>Video call</span>
              </button>
            </div>
          )}
        </div>
      </header>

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
          <div className="mx-auto my-6 max-w-sm rounded-2xl bg-card/90 border border-border/70 px-4 py-3 text-center text-xs text-muted-foreground shadow-sm">
            <Lock className="w-3.5 h-3.5 text-primary inline mr-1 -mt-0.5" />
            Messages and calls are end-to-end encrypted. No one outside of this chat can read or listen to them.
          </div>
        )}

        {groupedDates.map(({ m, showDate, isContinuation }) => {
          const mine = m.senderId === currentUser.uid;
          const gifPayload = !m.decryptionError ? parseGifMessage(m.text) : null;
          return (
            <React.Fragment key={m.id}>
              {showDate && (
                <div className="flex justify-center py-2">
                  <span className="rounded-lg bg-card/90 border border-border/60 px-3 py-1 text-[11px] font-medium text-muted-foreground shadow-xs">
                    {formatDateBadge(m.createdAtMs)}
                  </span>
                </div>
              )}

              <div
                className={`msg-enter flex ${mine ? 'justify-end' : 'justify-start'} ${
                  isContinuation ? 'mt-0.5' : 'mt-2'
                }`}
              >
                <div
                  style={{
                    background: mine ? 'var(--bubble-out)' : 'var(--bubble-in)',
                    color: mine ? 'var(--bubble-out-foreground)' : 'var(--bubble-in-foreground)',
                  }}
                  className={`max-w-[85%] sm:max-w-[68%] ${
                    gifPayload ? 'p-1.5' : 'px-3 py-2'
                  } rounded-2xl text-[14.5px] leading-snug shadow-xs ${
                    mine
                      ? isContinuation
                        ? ''
                        : 'rounded-tr-sm'
                      : isContinuation
                      ? 'border border-border/40'
                      : 'rounded-tl-sm border border-border/40'
                  } ${m.decryptionError ? 'italic opacity-75' : ''}`}
                >
                  {gifPayload ? (
                    <GifMessageBubble
                      gif={gifPayload}
                      onPreview={(url, title) => setLightbox({ url, fileName: title })}
                    />
                  ) : (
                    m.text && <div className="whitespace-pre-wrap break-words">{m.text}</div>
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
                        onCancelUpload={handleCancelUpload}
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
                    <span>
                      {new Date(m.createdAtMs).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {mine && <CheckCheck className="w-3.5 h-3.5 read-tick" />}
                  </div>
                </div>
              </div>
            </React.Fragment>
          );
        })}

        {isPeerTyping && (
          <div
            className="flex items-center gap-1.5 px-3.5 py-2.5 w-fit rounded-2xl rounded-tl-sm border border-border/40 shadow-xs mt-2"
            style={{ background: 'var(--bubble-in)' }}
          >
            <span className="typing-dot" />
            <span className="typing-dot" />
            <span className="typing-dot" />
          </div>
        )}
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
            onSelectEmoji={(em) => handleType(`${text}${em}`)}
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

      {/* Pill Composer Bar (strict min-w-0 guarantees Voice/Send button never clips past right edge) */}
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
          <div className="flex-1 min-w-0 flex items-center gap-3 px-4 h-11 sm:h-12 rounded-full bg-card border border-destructive/40 shadow-sm">
            <span className="recording-dot shrink-0" />
            <span className="text-sm font-medium flex-1 truncate">
              Recording encrypted voice note…
            </span>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              onClick={stopRecording}
              className="h-9 w-9 rounded-full bg-destructive/15 text-destructive shrink-0 active:scale-90 transition-transform"
              title="Stop & send voice note"
            >
              <Square className="w-4 h-4 fill-current" />
            </Button>
          </div>
        ) : (
          <div className="flex-1 min-w-0 flex items-center gap-0.5 sm:gap-1 rounded-full bg-card border border-border/80 px-1.5 sm:px-2 h-11 sm:h-12 shadow-xs">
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
              <Smile className="w-5 h-5" />
            </button>

            <input
              type="text"
              value={text}
              onChange={(e) => handleType(e.target.value)}
              placeholder={noKey ? 'Syncing encryption key…' : 'Message'}
              disabled={noKey}
              className="flex-1 min-w-0 w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none px-1"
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
              <Paperclip className="w-5 h-5" />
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
            className="h-11 w-11 sm:h-12 sm:w-12 rounded-full bg-primary text-primary-foreground hover:bg-primary/90 active:scale-90 transition-transform shadow-md shrink-0"
            disabled={noKey || sending}
            aria-label="Send message"
          >
            <Send className="w-4 h-4" />
          </Button>
        ) : !recording ? (
          <Button
            type="button"
            size="icon"
            disabled={noKey}
            onClick={() => void startRecording()}
            title="Record voice note"
            aria-label="Record voice note"
            className="h-11 w-11 sm:h-12 sm:w-12 rounded-full bg-primary text-primary-foreground hover:bg-primary/90 active:scale-90 transition-transform shadow-md shrink-0"
          >
            <Mic className="w-5 h-5" />
          </Button>
        ) : null}
      </form>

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
    </div>
  );
};

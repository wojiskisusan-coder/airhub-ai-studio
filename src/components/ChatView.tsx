import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  FileUp,
  Film,
  Image as ImageIcon,
  Info,
  Lock,
  Mic,
  Paperclip,
  Phone,
  Send,
  ShieldAlert,
  Square,
  Video,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { DecryptedMessage, UserPublicProfile } from '../types/chat';
import { AirHubThemeId } from '../lib/chatThemes';
import { formatAppError } from '../lib/firebase';
import {
  realtimeClient,
  sendEncryptedAttachmentWithProgress,
  sendEncryptedTextMessage,
  sendTypingStateFirestore,
} from '../lib/realtimeClient';
import { AttachmentCard } from './AttachmentCard';
import { VerifiedBadge } from './VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Button } from './ui/button';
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

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const typingStopTimerRef = useRef<number | null>(null);
  const lastTypingEmitRef = useRef<number>(0);
  const lastFirestoreTypingAtRef = useRef<number>(0);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: 'smooth',
    });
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

  const send = async () => {
    const t = text.trim();
    if (!t || sending || !myPrivateKey) return;
    setText('');
    setSending(true);
    if (typingStopTimerRef.current) {
      window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    lastTypingEmitRef.current = 0;
    lastFirestoreTypingAtRef.current = 0;
    realtimeClient.send('typing:state', { targetId: null, peerId: peer.uid });
    try {
      await sendEncryptedTextMessage({
        myUid: currentUser.uid,
        myPublicKeyX: currentUser.publicKeyJwk?.x,
        peer,
        myPrivateKey,
        text: t,
      });
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to send message'));
      setText(t);
    } finally {
      setSending(false);
    }
  };

  const sendFile = async (file: File) => {
    if (!myPrivateKey) {
      toast.error('Local encryption key is unavailable.');
      return;
    }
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

  const noKey = !myPrivateKey || !peer.publicKeyJwk;

  return (
    <div
      data-chat-theme={chatTheme}
      className="relative flex-1 flex flex-col min-w-0 chat-surface h-full"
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
        for (const f of files) {
          void sendFile(f);
        }
      }}
    >
      {/* Header */}
      <header className="px-3 py-3 border-b border-border/70 liquid-glass flex items-center gap-2.5 text-foreground shrink-0 pt-safe">
        <Button
          size="icon"
          variant="ghost"
          className="md:hidden h-11 w-11 shrink-0"
          onClick={onBack}
          aria-label="Back to chats"
        >
          <ArrowLeft className="w-5 h-5" />
        </Button>

        <Avatar className="w-10 h-10 ring-2 ring-primary/30 shrink-0">
          {peer.avatarUrl && <AvatarImage src={peer.avatarUrl} alt={peer.displayName} />}
          <AvatarFallback
            className="text-white font-semibold"
            style={{ backgroundColor: peer.accentColor }}
          >
            {peer.displayName.charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>

        <div className="flex-1 min-w-0">
          <div className="font-semibold truncate flex items-center gap-1.5">
            <span className="truncate">{peer.displayName}</span>
            <VerifiedBadge
              tier={peer.verifiedBadge}
              perks={peer.badgePerks}
              size="sm"
              interactive
            />
          </div>
          <div className="text-xs text-muted-foreground flex items-center gap-1 truncate">
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                isPeerOnline ? 'bg-success' : 'bg-muted-foreground/40'
              }`}
            />
            {isPeerTyping ? (
              <span className="text-primary font-medium">typing…</span>
            ) : (
              <span>{isPeerOnline ? 'online' : 'offline'}</span>
            )}
            <span>·</span>
            <Lock className="w-3 h-3 shrink-0" />
            <span>E2EE</span>
            {peer.company && (
              <span className="hidden sm:inline truncate">· {peer.company}</span>
            )}
          </div>
        </div>

        <Button
          size="icon"
          variant="ghost"
          className="h-11 w-11 shrink-0"
          disabled={noKey}
          onClick={() => onStartCall('audio')}
          title="Audio call"
        >
          <Phone className="w-5 h-5" />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          className="h-11 w-11 shrink-0"
          disabled={noKey}
          onClick={() => onStartCall('video')}
          title="Video call"
        >
          <Video className="w-5 h-5" />
        </Button>
        <Button
          size="icon"
          variant={showInfoDrawer ? 'secondary' : 'ghost'}
          className="h-11 w-11 shrink-0"
          onClick={onToggleInfoDrawer}
          title="Contact details"
        >
          <Info className="w-5 h-5" />
        </Button>
      </header>

      {noKey && (
        <div className="m-3 p-3 rounded-xl liquid-glass-card text-muted-foreground text-sm flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" />
          <span>
            {!myPrivateKey
              ? 'Syncing your encryption key…'
              : "This contact hasn't published an encryption key yet."}
          </span>
        </div>
      )}

      {dragActive && (
        <div className="pointer-events-none absolute inset-4 z-20 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-background/90 text-foreground backdrop-blur">
          <FileUp className="w-8 h-8 mb-2 text-primary" />
          <p className="font-semibold text-sm">Drop files to send encrypted</p>
          <p className="text-xs text-muted-foreground">
            Transfer progress syncs immediately for both devices
          </p>
        </div>
      )}

      {/* Timeline */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto scrollbar-thin px-3 py-4 space-y-1.5"
      >
        {messages.map((m, i) => {
          const mine = m.senderId === currentUser.uid;
          const prev = messages[i - 1];
          const grouped = prev && prev.senderId === m.senderId;

          return (
            <div
              key={m.id}
              className={`msg-enter flex ${mine ? 'justify-end' : 'justify-start'}`}
            >
              <div
                style={{
                  background: mine ? 'var(--bubble-out)' : 'var(--bubble-in)',
                  color: mine ? 'var(--bubble-out-foreground)' : 'var(--bubble-in-foreground)',
                }}
                className={`max-w-[82%] sm:max-w-[74%] px-3 py-2 rounded-2xl text-[15px] leading-snug shadow-sm ${
                  mine ? 'rounded-br-md' : 'rounded-bl-md border border-border/60'
                } ${grouped ? 'mt-0.5' : 'mt-2'} ${
                  m.decryptionError ? 'italic opacity-75' : ''
                }`}
              >
                {m.text && <div>{m.text}</div>}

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
                  className={`text-[10px] mt-0.5 opacity-70 flex items-center gap-1 ${
                    mine ? 'justify-end' : ''
                  }`}
                >
                  <span>
                    {new Date(m.createdAtMs).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                  {mine && <Check className="w-3.5 h-3.5 opacity-80" />}
                </div>
              </div>
            </div>
          );
        })}

        {isPeerTyping && (
          <div
            className="flex items-center gap-1.5 px-3 py-2 w-fit rounded-2xl border border-border/60"
            style={{ background: 'var(--bubble-in)' }}
          >
            <span className="typing-dot" />
            <span className="typing-dot" />
            <span className="typing-dot" />
          </div>
        )}
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
        className="p-2.5 sm:p-3 border-t border-border/70 liquid-glass flex items-center gap-1 sm:gap-2 text-foreground shrink-0 pb-safe"
      >
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void sendFile(f);
            e.target.value = '';
          }}
        />
        <input
          ref={videoInputRef}
          type="file"
          accept="video/*"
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
            for (const f of files) {
              void sendFile(f);
            }
            e.target.value = '';
          }}
        />

        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-11 w-10 shrink-0"
          disabled={noKey}
          onClick={() => imageInputRef.current?.click()}
          title="Send image"
        >
          <ImageIcon className="w-5 h-5" />
        </Button>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-11 w-10 shrink-0"
          disabled={noKey}
          onClick={() => videoInputRef.current?.click()}
          title="Send video"
        >
          <Film className="w-5 h-5" />
        </Button>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-11 w-10 shrink-0"
          disabled={noKey}
          onClick={() => fileInputRef.current?.click()}
          title="Send file"
        >
          <Paperclip className="w-5 h-5" />
        </Button>

        {recording ? (
          <div className="flex-1 flex items-center gap-3 px-4 h-11 rounded-full bg-destructive/10 border border-destructive/30">
            <span className="recording-dot" />
            <span className="text-sm font-medium">Recording…</span>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              onClick={stopRecording}
              className="ml-auto h-8 w-8"
              title="Stop & send voice note"
            >
              <Square className="w-4 h-4 text-destructive" />
            </Button>
          </div>
        ) : (
          <Input
            value={text}
            onChange={(e) => handleType(e.target.value)}
            placeholder={noKey ? 'Syncing encryption key…' : 'Type a message'}
            disabled={noKey}
            className="rounded-full bg-card/85 flex-1 h-11"
          />
        )}

        {text.trim() ? (
          <Button
            type="submit"
            size="icon"
            className="h-11 w-11 rounded-full gradient-brand text-primary-foreground shrink-0"
            disabled={noKey || sending}
          >
            <Send className="w-4 h-4" />
          </Button>
        ) : !recording ? (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            disabled={noKey}
            onClick={() => void startRecording()}
            title="Record voice note"
            className="h-11 w-11 shrink-0"
          >
            <Mic className="w-5 h-5" />
          </Button>
        ) : null}
      </form>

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
